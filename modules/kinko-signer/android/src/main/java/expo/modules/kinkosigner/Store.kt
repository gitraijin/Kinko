package expo.modules.kinkosigner

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Connected apps, their permissions and the activity log. Like Amber, an app
 * is connected per account: the same app can use two accounts with different
 * rules. Small JSON files, written through on every change; all access is
 * synchronized because the content provider runs on binder threads.
 */
object Store {
  data class App(
    val id: String,          // "<appKey>|<pubkey>"
    val key: String,         // package name, or "web:<host>"
    val pubkey: String,      // account this connection signs with
    val name: String,
    val policy: String,      // "basic" | "manual"
    val createdAt: Long,
    val lastUsed: Long,
  )

  /**
   * kind = -1: any kind / not applicable. until = 0: forever.
   * scope: "" for the whole kind, else one target (a Kinko Gate service or SSH
   * login); label says what that target is ("Grafana · monitor01").
   */
  data class Permission(val appId: String, val type: String, val kind: Int, val allow: Boolean, val until: Long, val scope: String = "", val label: String = "")

  data class LogEntry(
    val time: Long,
    val appId: String,
    val type: String,
    val kind: Int,
    /** "approved" | "rejected" | "auto" | "auto_rejected" | "error" */
    val result: String,
    val detail: String,
  )

  /**
   * Payments an app may make without asking (sats): each at most perPayment,
   * together at most perDay per calendar day. No budget: every payment asks.
   */
  data class Budget(val appId: String, val perPayment: Long, val perDay: Long)

  private data class Spend(val appId: String, val time: Long, val sats: Long)

  private const val LOG_LIMIT = 2000

  private lateinit var dir: File
  private var apps: MutableList<App>? = null
  private var permissions: MutableList<Permission>? = null
  private var log: MutableList<LogEntry>? = null
  private var budgets: MutableList<Budget>? = null
  private var spends: MutableList<Spend>? = null

  fun init(context: Context) {
    if (!::dir.isInitialized) dir = File(context.applicationContext.filesDir, "kinko").apply { mkdirs() }
  }

  fun appId(key: String, pubkey: String) = "$key|$pubkey"

  // ---------------------------------------------------------------- apps

  @Synchronized fun apps(): List<App> = appList().toList()

  @Synchronized fun app(id: String): App? = appList().firstOrNull { it.id == id }

  @Synchronized fun appsFor(key: String): List<App> = appList().filter { it.key == key }

  @Synchronized
  fun connect(key: String, pubkey: String, name: String, policy: String): App {
    val id = appId(key, pubkey)
    val list = appList()
    val now = System.currentTimeMillis()
    val existing = list.indexOfFirst { it.id == id }
    val app = if (existing >= 0) list[existing].copy(policy = policy, lastUsed = now)
    else App(id, key, pubkey, name, policy, now, now)
    if (existing >= 0) list[existing] = app else list.add(app)
    saveApps()
    return app
  }

  @Synchronized
  fun updateApp(id: String, name: String? = null, policy: String? = null) {
    val list = appList()
    val i = list.indexOfFirst { it.id == id }
    if (i < 0) return
    list[i] = list[i].copy(name = name ?: list[i].name, policy = policy ?: list[i].policy)
    saveApps()
  }

  @Synchronized
  fun touch(id: String) {
    val list = appList()
    val i = list.indexOfFirst { it.id == id }
    if (i < 0) return
    list[i] = list[i].copy(lastUsed = System.currentTimeMillis())
    saveApps()
  }

  /**
   * The same app came back under a new key (a website's NIP-46 login makes a
   * new client key each time): move the connection, its rules and its log over
   * instead of keeping a dead duplicate.
   */
  @Synchronized
  fun rekey(oldId: String, newKey: String): App? {
    val list = appList()
    val i = list.indexOfFirst { it.id == oldId }
    if (i < 0) return null
    val old = list[i]
    val newId = appId(newKey, old.pubkey)
    if (newId == oldId) return old
    list.removeAll { it.id == newId }
    val moved = old.copy(id = newId, key = newKey)
    list[list.indexOfFirst { it.id == oldId }] = moved
    val perms = permissionList()
    perms.removeAll { it.appId == newId }
    perms.replaceAll { if (it.appId == oldId) it.copy(appId = newId) else it }
    logList().replaceAll { if (it.appId == oldId) it.copy(appId = newId) else it }
    budgetList().removeAll { it.appId == newId }
    budgetList().replaceAll { if (it.appId == oldId) it.copy(appId = newId) else it }
    spendList().replaceAll { if (it.appId == oldId) it.copy(appId = newId) else it }
    saveApps()
    savePermissions()
    saveLog()
    saveBudgets()
    return moved
  }

  /** Disconnecting forgets the app completely: rules and its log entries. */
  @Synchronized
  fun removeApp(id: String) {
    appList().removeAll { it.id == id }
    permissionList().removeAll { it.appId == id }
    logList().removeAll { it.appId == id }
    budgetList().removeAll { it.appId == id }
    spendList().removeAll { it.appId == id }
    saveApps()
    savePermissions()
    saveLog()
    saveBudgets()
  }

  @Synchronized
  fun removeAccount(pubkey: String) {
    val ids = appList().filter { it.pubkey == pubkey }.map { it.id }.toSet()
    appList().removeAll { it.id in ids }
    permissionList().removeAll { it.appId in ids }
    logList().removeAll { it.appId in ids }
    budgetList().removeAll { it.appId in ids }
    spendList().removeAll { it.appId in ids }
    saveApps()
    savePermissions()
    saveLog()
    saveBudgets()
  }

  // ---------------------------------------------------------------- permissions

  @Synchronized fun permissions(appId: String): List<Permission> = permissionList().filter { it.appId == appId }

  /** Choices that run out (an hour, a day) and have not yet: the active sessions. */
  @Synchronized fun activeSessions(): List<Permission> {
    val now = System.currentTimeMillis()
    val ids = appList().map { it.id }.toSet()
    return permissionList().filter { it.until > now && it.appId in ids }.sortedBy { it.until }
  }

  /**
   * The rule for (type, kind[, scope]), else for (type, any kind); expired rules
   * are ignored. A scoped request (one gate service) only takes a rule for that
   * same scope: an hour for Grafana does not let SSH through.
   */
  @Synchronized
  fun permission(appId: String, type: String, kind: Int, scope: String = ""): Permission? {
    val now = System.currentTimeMillis()
    val live = permissionList().filter { it.appId == appId && it.type == type && (it.until == 0L || it.until > now) }
    return live.firstOrNull { it.kind == kind && kind != -1 && it.scope == scope } ?: live.firstOrNull { it.kind == -1 && it.scope == "" }
  }

  @Synchronized
  fun setPermission(appId: String, type: String, kind: Int, allow: Boolean, until: Long, scope: String = "", label: String = "") {
    val list = permissionList()
    val old = list.firstOrNull { it.appId == appId && it.type == type && it.kind == kind && it.scope == scope }
    list.removeAll { it.appId == appId && it.type == type && it.kind == kind && it.scope == scope }
    list.add(Permission(appId, type, kind, allow, until, scope, label.ifEmpty { old?.label ?: "" }))
    savePermissions()
  }

  @Synchronized
  fun removePermission(appId: String, type: String, kind: Int, scope: String = "") {
    permissionList().removeAll { it.appId == appId && it.type == type && it.kind == kind && it.scope == scope }
    savePermissions()
  }

  // ---------------------------------------------------------------- payment budgets

  @Synchronized fun budget(appId: String): Budget? = budgetList().firstOrNull { it.appId == appId }

  /** perDay 0 removes the budget (every payment asks again). */
  @Synchronized
  fun setBudget(appId: String, perPayment: Long, perDay: Long) {
    budgetList().removeAll { it.appId == appId }
    if (perDay > 0) budgetList().add(Budget(appId, perPayment.coerceIn(1, perDay), perDay))
    saveBudgets()
  }

  /** Sats this app paid today (local calendar day), asked or not. */
  @Synchronized
  fun spentToday(appId: String): Long {
    val start = startOfToday()
    return spendList().filter { it.appId == appId && it.time >= start }.sumOf { it.sats }
  }

  @Synchronized
  fun addSpend(appId: String, sats: Long) {
    val list = spendList()
    list.add(Spend(appId, System.currentTimeMillis(), sats))
    // A week is plenty for "today".
    val cutoff = System.currentTimeMillis() - 7 * 24 * 3600_000L
    list.removeAll { it.time < cutoff }
    saveBudgets()
  }

  /** Inside the budget: may be paid without asking. */
  @Synchronized
  fun withinBudget(appId: String, sats: Long): Boolean {
    val b = budget(appId) ?: return false
    return sats in 1..b.perPayment && spentToday(appId) + sats <= b.perDay
  }

  private fun startOfToday(): Long = java.util.Calendar.getInstance().apply {
    set(java.util.Calendar.HOUR_OF_DAY, 0)
    set(java.util.Calendar.MINUTE, 0)
    set(java.util.Calendar.SECOND, 0)
    set(java.util.Calendar.MILLISECOND, 0)
  }.timeInMillis

  // ---------------------------------------------------------------- log

  @Synchronized
  fun log(appId: String, type: String, kind: Int, result: String, detail: String = "") {
    val list = logList()
    list.add(0, LogEntry(System.currentTimeMillis(), appId, type, kind, result, detail.take(200)))
    while (list.size > LOG_LIMIT) list.removeAt(list.size - 1)
    saveLog()
  }

  @Synchronized
  fun logEntries(appId: String?, limit: Int): List<LogEntry> =
    logList().asSequence().filter { appId == null || it.appId == appId }.take(limit).toList()

  @Synchronized
  fun clearLog(appId: String?) {
    if (appId == null) logList().clear() else logList().removeAll { it.appId == appId }
    saveLog()
  }

  // ---------------------------------------------------------------- backup

  /** Apps and their rules (no keys, no log) for the app backup. */
  @Synchronized
  fun backup(): JSONObject = JSONObject()
    .put("apps", JSONArray().apply {
      appList().forEach {
        put(JSONObject().put("key", it.key).put("pubkey", it.pubkey).put("name", it.name).put("policy", it.policy).put("createdAt", it.createdAt).put("lastUsed", it.lastUsed))
      }
    })
    .put("permissions", JSONArray().apply {
      permissionList().forEach {
        put(JSONObject().put("appId", it.appId).put("type", it.type).put("kind", it.kind).put("allow", it.allow).put("until", it.until).put("scope", it.scope).put("label", it.label))
      }
    })
    .put("budgets", JSONArray().apply {
      budgetList().forEach { put(JSONObject().put("appId", it.appId).put("perPayment", it.perPayment).put("perDay", it.perDay)) }
    })

  /**
   * Puts apps back from a backup, only for accounts in `accounts`. An app that
   * is already connected keeps its own settings. Returns how many came back.
   */
  @Synchronized
  fun restore(json: JSONObject, accounts: Set<String>): Int {
    val list = appList()
    val perms = permissionList()
    val restored = mutableSetOf<String>()
    val apps = json.optJSONArray("apps") ?: JSONArray()
    for (i in 0 until apps.length()) {
      val o = apps.getJSONObject(i)
      val key = o.getString("key")
      val pubkey = o.getString("pubkey")
      val id = appId(key, pubkey)
      if (pubkey !in accounts || list.any { it.id == id }) continue
      val policy = o.optString("policy").takeIf { it == "basic" || it == "manual" } ?: "manual"
      list.add(App(id, key, pubkey, o.optString("name", key), policy, o.optLong("createdAt"), o.optLong("lastUsed")))
      restored.add(id)
    }
    val rules = json.optJSONArray("permissions") ?: JSONArray()
    for (i in 0 until rules.length()) {
      val o = rules.getJSONObject(i)
      val appId = o.getString("appId")
      if (appId !in restored) continue
      perms.add(Permission(appId, o.getString("type"), o.getInt("kind"), o.getBoolean("allow"), o.optLong("until"), o.optString("scope"), o.optString("label")))
    }
    val savedBudgets = json.optJSONArray("budgets") ?: JSONArray()
    for (i in 0 until savedBudgets.length()) {
      val o = savedBudgets.getJSONObject(i)
      val appId = o.getString("appId")
      if (appId !in restored) continue
      budgetList().add(Budget(appId, o.getLong("perPayment"), o.getLong("perDay")))
    }
    saveApps()
    savePermissions()
    saveBudgets()
    return restored.size
  }

  // ---------------------------------------------------------------- persistence

  private fun appList(): MutableList<App> = apps ?: read("apps.json").let { json ->
    (0 until json.length()).map { i ->
      val o = json.getJSONObject(i)
      App(o.getString("id"), o.getString("key"), o.getString("pubkey"), o.getString("name"), o.getString("policy"), o.getLong("createdAt"), o.getLong("lastUsed"))
    }.toMutableList().also { apps = it }
  }

  private fun permissionList(): MutableList<Permission> = permissions ?: read("permissions.json").let { json ->
    (0 until json.length()).map { i ->
      val o = json.getJSONObject(i)
      Permission(o.getString("appId"), o.getString("type"), o.getInt("kind"), o.getBoolean("allow"), o.getLong("until"), o.optString("scope"), o.optString("label"))
    }.toMutableList().also { permissions = it }
  }

  private fun logList(): MutableList<LogEntry> = log ?: read("log.json").let { json ->
    // Entries of apps that are gone (disconnected before 0.3.1 kept them) are dropped.
    val known = appList().map { it.id }.toSet()
    (0 until json.length()).map { i ->
      val o = json.getJSONObject(i)
      LogEntry(o.getLong("time"), o.getString("appId"), o.getString("type"), o.getInt("kind"), o.getString("result"), o.optString("detail"))
    }.filter { it.appId in known }.toMutableList().also { log = it }
  }

  /** budgets.json: {"budgets": [...], "spends": [...]} */
  private fun budgetFile(): JSONObject {
    val file = File(dir, "budgets.json")
    if (!file.exists()) return JSONObject()
    return try { JSONObject(file.readText()) } catch (e: Exception) { JSONObject() }
  }

  private fun budgetList(): MutableList<Budget> = budgets ?: budgetFile().optJSONArray("budgets").let { json ->
    val a = json ?: JSONArray()
    (0 until a.length()).map { i ->
      val o = a.getJSONObject(i)
      Budget(o.getString("appId"), o.getLong("perPayment"), o.getLong("perDay"))
    }.toMutableList().also { budgets = it }
  }

  private fun spendList(): MutableList<Spend> = spends ?: budgetFile().optJSONArray("spends").let { json ->
    val a = json ?: JSONArray()
    (0 until a.length()).map { i ->
      val o = a.getJSONObject(i)
      Spend(o.getString("appId"), o.getLong("time"), o.getLong("sats"))
    }.toMutableList().also { spends = it }
  }

  private fun saveBudgets() {
    val o = JSONObject()
      .put("budgets", JSONArray().apply { budgetList().forEach { put(JSONObject().put("appId", it.appId).put("perPayment", it.perPayment).put("perDay", it.perDay)) } })
      .put("spends", JSONArray().apply { spendList().forEach { put(JSONObject().put("appId", it.appId).put("time", it.time).put("sats", it.sats)) } })
    val tmp = File(dir, "budgets.json.tmp")
    tmp.writeText(o.toString())
    tmp.renameTo(File(dir, "budgets.json"))
  }

  private fun saveApps() = write("apps.json", JSONArray().apply {
    appList().forEach {
      put(JSONObject().put("id", it.id).put("key", it.key).put("pubkey", it.pubkey).put("name", it.name).put("policy", it.policy).put("createdAt", it.createdAt).put("lastUsed", it.lastUsed))
    }
  })

  private fun savePermissions() = write("permissions.json", JSONArray().apply {
    permissionList().forEach {
      put(JSONObject().put("appId", it.appId).put("type", it.type).put("kind", it.kind).put("allow", it.allow).put("until", it.until).put("scope", it.scope).put("label", it.label))
    }
  })

  private fun saveLog() = write("log.json", JSONArray().apply {
    logList().forEach {
      put(JSONObject().put("time", it.time).put("appId", it.appId).put("type", it.type).put("kind", it.kind).put("result", it.result).put("detail", it.detail))
    }
  })

  private fun read(name: String): JSONArray {
    val file = File(dir, name)
    if (!file.exists()) return JSONArray()
    return try { JSONArray(file.readText()) } catch (e: Exception) { JSONArray() }
  }

  /** Write to a temp file and rename, so a crash never leaves half a file. */
  private fun write(name: String, json: JSONArray) {
    val tmp = File(dir, "$name.tmp")
    tmp.writeText(json.toString())
    tmp.renameTo(File(dir, name))
  }
}
