import { requireOptionalNativeModule } from 'expo';

import { nativeTranslator } from '@/features/translation/native';

import type { NativePhonetics } from './service';

/** From modules/hebrew-phonetics. Null where that is not compiled in, such as Expo Go. */
export const nativePhonetics = requireOptionalNativeModule<NativePhonetics>('HebrewPhonetics');

export const getConnection = () => nativeTranslator?.getConnection() ?? 'other';
