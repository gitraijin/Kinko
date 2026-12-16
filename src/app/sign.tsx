import { SignScreen } from '@/sign/SignScreen';

/**
 * The approval screen as a router route. On Android it runs as its own root
 * (SignActivity, "KinkoSign"); this route only exists so the web build (the
 * demo screenshots) can show it as well. Nothing links to it.
 */
export default function SignRoute() {
  return <SignScreen />;
}