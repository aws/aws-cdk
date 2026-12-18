import type { Media } from '../actions/parameters/media';
import type { ParameterValue } from '../parameter-value';

/**
 * Render a `Media` struct to its flow language form.
 */
export function renderMedia(media: Media): object {
  return {
    Uri: media.uri.jsonValue,
    SourceType: media.sourceType,
    MediaType: media.mediaType,
  };
}

/**
 * Render a map of flow values to its flow language form, keeping the keys as
 * they were given — a key may itself be a JSON path.
 */
export function renderParameterValueMap(values: { [key: string]: ParameterValue }): object {
  return Object.fromEntries(
    Object.entries(values).map(([key, value]) => [key, value.jsonValue]),
  );
}

/**
 * Drop every entry whose value is `undefined`, so that unset optional
 * parameters are omitted from the rendered flow language rather than emitted as
 * `null`.
 */
export function omitUndefined(parameters: Record<string, unknown>): object {
  return Object.fromEntries(
    Object.entries(parameters).filter(([, value]) => value !== undefined),
  );
}
