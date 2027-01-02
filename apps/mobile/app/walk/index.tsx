/** Walk as a page of its own, when the bottom bar already has five tabs. */
import { WalkPage } from '../../src/features/walk/page/WalkPage';

export default function WalkScreen() {
  return <WalkPage isTab={false} />;
}
