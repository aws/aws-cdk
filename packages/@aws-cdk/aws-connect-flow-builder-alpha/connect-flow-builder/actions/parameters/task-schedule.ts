import type { DurationValue } from '../../duration-value';
import type { ParameterValue } from '../../parameter-value';
import { renderDurationString } from '../../private/duration';

/**
 * When a `CreateTask` action's task becomes due.
 *
 * A task can be scheduled by a delay from the moment it is created or by an
 * absolute time, and Amazon Connect Customer rejects a task that sets both — use the
 * static factory methods to choose.
 *
 * @see https://docs.aws.amazon.com/connect/latest/devguide/createtask.html
 */
export class TaskSchedule {
  /**
   * Make the task due a fixed time after the flow creates it.
   *
   * Amazon Connect Customer documents a maximum of six days but does not check it when
   * the flow is saved, so a longer delay fails at contact time instead.
   *
   * @param delay how long after the task is created it becomes due, at least one second. A reference must
   * resolve to a number of seconds.
   */
  public static afterDelay(delay: DurationValue): TaskSchedule {
    return new TaskSchedule({ DelaySeconds: renderDurationString(delay, 'seconds', 'afterDelay') });
  }

  /**
   * Make the task due at an absolute time.
   *
   * Amazon Connect Customer expects an ISO 8601 timestamp such as
   * `2026-10-01T12:00:00Z`, but does not check the format when the flow is
   * saved, so a malformed one fails at contact time instead. Usually this is a
   * reference to a value an earlier action worked out.
   *
   * @param time the time the task becomes due
   */
  public static at(time: ParameterValue): TaskSchedule {
    return new TaskSchedule({ ScheduledTime: time.jsonValue });
  }

  private readonly json: object;

  private constructor(json: object) {
    this.json = json;
  }

  /**
   * Render this schedule to its flow language form.
   *
   * Called while the flow is being rendered; there is no need to call it
   * directly.
   */
  public renderSchedule(): object {
    return this.json;
  }
}
