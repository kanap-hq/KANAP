import { useFeatures } from './FeaturesContext';

/**
 * Whether the screens of the interface model may show (and call its routes): only once the
 * configuration has loaded and the server announces the model. The one reading of this switch
 * by the screens.
 */
export function useInterfaceTargetModel(): boolean {
  const { config, isLoading } = useFeatures();
  return !isLoading && config?.features?.interfaceTargetModel === true;
}
