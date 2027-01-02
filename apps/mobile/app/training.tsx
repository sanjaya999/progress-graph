/** Training over the whole screen. Back, the arrow and leaving the app all keep the workout. */
import { Redirect } from 'expo-router';

import { Training } from '../src/features/gym/Training';
import { useTraining } from '../src/features/gym/trainingRoute';

export default function TrainingPage() {
  const shown = useTraining();
  // Without the Gym tab there is no workout to show, as after a link straight to here.
  return shown ? <Training {...shown} /> : <Redirect href="/gym" />;
}
