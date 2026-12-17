import type { CfnAlarm } from './cloudwatch.generated';
import type { TimeZone } from '../../core';

/**
 * Options for a wall clock evaluation window
 */
export interface WallClockWindowOptions {
  /**
   * The time zone that determines where the clock boundaries fall.
   *
   * Use a predefined IANA zone (e.g. `TimeZone.AMERICA_NEW_YORK`), or `TimeZone.of()` for a
   * fixed UTC offset such as `'+05:30'`.
   *
   * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation-window.html#wall-clock-timezone
   *
   * @default - UTC
   */
  readonly timeZone?: TimeZone;
}

/**
 * The evaluation window an alarm uses to select the range of metric data it evaluates
 *
 * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation-window.html
 */
export abstract class EvaluationWindow {
  /**
   * Evaluate the most recent data points as they arrive (the default behavior)
   *
   * The evaluated range slides forward continuously with the arrival of new data.
   * Omitting the evaluation window has the same effect.
   */
  public static slidingWindow(): EvaluationWindow {
    return new SlidingWindow();
  }

  /**
   * Align the evaluated range to fixed clock boundaries that match the alarm's period
   *
   * For example the top of the hour, midnight, or the start of the calendar week, in the
   * given time zone (UTC by default).
   *
   * @see https://docs.aws.amazon.com/AmazonCloudWatch/latest/monitoring/alarm-evaluation-window.html#wall-clock-window
   */
  public static wallClockWindow(options: WallClockWindowOptions = {}): EvaluationWindow {
    return new WallClockWindow(options);
  }

  /**
   * Whether this is a wall clock window
   *
   * @internal
   */
  public abstract readonly _isWallClockWindow: boolean;

  /**
   * The time zone name of a wall clock window, if one was given
   *
   * @internal
   */
  public abstract readonly _timeZoneName: string | undefined;

  /**
   * Render the CfnAlarm evaluation window union
   *
   * @internal
   */
  public abstract _render(): CfnAlarm.EvaluationWindowProperty;
}

class SlidingWindow extends EvaluationWindow {
  public readonly _isWallClockWindow = false;
  public readonly _timeZoneName = undefined;

  public _render(): CfnAlarm.EvaluationWindowProperty {
    return { slidingWindow: {} };
  }
}

class WallClockWindow extends EvaluationWindow {
  public readonly _isWallClockWindow = true;
  public readonly _timeZoneName: string | undefined;

  constructor(options: WallClockWindowOptions) {
    super();
    this._timeZoneName = options.timeZone?.timezoneName;
  }

  public _render(): CfnAlarm.EvaluationWindowProperty {
    return { wallClockWindow: { timezone: this._timeZoneName } };
  }
}
