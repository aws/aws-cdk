import type * as iotevents from '@aws-cdk/aws-iotevents-alpha';
import type { Construct } from 'constructs';

/**
 * The action to reset an existing timer.
 */
export class ResetTimerAction implements iotevents.IAction {
  /**
   * @param timerName - the name of the timer
   */
  constructor(private readonly timerName: string) {}

  /**
   * @internal
   */
  public _bind(_scope: Construct, _options: iotevents.ActionBindOptions): iotevents.ActionConfig {
    return {
      configuration: {
        resetTimer: {
          timerName: this.timerName,
        },
      },
    };
  }
}
