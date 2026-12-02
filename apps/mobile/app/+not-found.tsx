import { Redirect } from 'expo-router';

/** Unknown deep links land on Overview (or sign-in, via its guard). */
export default function NotFound() {
  return <Redirect href="/" />;
}
