import { requireOptionalNativeModule } from 'expo';

import type { NativeTranslator } from './service';

/** From modules/mlkit-translation. Null where that is not compiled in, such as Expo Go. */
export const nativeTranslator = requireOptionalNativeModule<NativeTranslator>('MlKitTranslation');
