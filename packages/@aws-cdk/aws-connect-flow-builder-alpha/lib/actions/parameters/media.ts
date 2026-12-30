import type { ParameterValue } from '../../parameter-value';

/**
 * Where the media played by an action is stored.
 */
export enum MediaSourceType {
  /**
   * An object in an Amazon S3 bucket.
   */
  S3 = 'S3',
}

/**
 * The kind of media played by an action.
 */
export enum MediaType {
  /**
   * An audio recording.
   */
  AUDIO = 'Audio',
}

/**
 * A media file played to a participant.
 */
export interface Media {
  /**
   * The location of the media file, for example
   * `s3://my-bucket/prompts/greeting.wav`.
   */
  readonly uri: ParameterValue;

  /**
   * Where the media file is stored.
   */
  readonly sourceType: MediaSourceType;

  /**
   * The kind of media the file holds.
   */
  readonly mediaType: MediaType;
}
