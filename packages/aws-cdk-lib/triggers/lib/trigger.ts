import type { IConstruct } from 'constructs';
import { Construct, Node } from 'constructs';
import type * as lambda from '../../aws-lambda';
import { CustomResource, Duration, Token } from '../../core';
import { ValidationError } from '../../core/lib/errors';
import type { IArrayBox } from '../../core/lib/helpers-internal';
import { Box, noBoxStackTraces } from '../../core/lib/helpers-internal';
import { lit } from '../../core/lib/private/literal-string';
import { TriggerProvider } from '../../custom-resource-handlers/dist/triggers/trigger-provider.generated';

const DEFAULT_PROVIDER_TIMEOUT = Duration.minutes(15);

/**
 * The `providerTimeout` values in seconds set by the triggers that share each provider.
 */
const providerTimeouts = new WeakMap<TriggerProvider, IArrayBox<number>>();

/**
 * Interface for triggers.
 */
export interface ITrigger extends IConstruct {
  /**
   * Adds trigger dependencies. Execute this trigger only after these construct
   * scopes have been provisioned.
   *
   * @param scopes - A list of construct scopes which this trigger will depend on.
   */
  executeAfter(...scopes: Construct[]): void;

  /**
   * Adds this trigger as a dependency on other constructs. This means that this
   * trigger will get executed *before* the given construct(s).
   *
   * @param scopes - A list of construct scopes which will take a dependency on
   * this trigger.
   */
  executeBefore(...scopes: Construct[]): void;
}

/**
 * Options for `Trigger`.
 */
export interface TriggerOptions {
  /**
   * Adds trigger dependencies. Execute this trigger only after these construct
   * scopes have been provisioned.
   *
   * You can also use `trigger.executeAfter()` to add additional dependencies.
   *
   * @default []
   */
  readonly executeAfter?: Construct[];

  /**
   * Adds this trigger as a dependency on other constructs. This means that this
   * trigger will get executed *before* the given construct(s).
   *
   * You can also use `trigger.executeBefore()` to add additional dependents.
   *
   * @default []
   */
  readonly executeBefore?: Construct[];

  /**
   * Re-executes the trigger every time the handler changes.
   *
   * This implies that the trigger is associated with the `currentVersion` of
   * the handler, which gets recreated every time the handler or its
   * configuration is updated.
   *
   * @default true
   */
  readonly executeOnHandlerChange?: boolean;

  /**
   * The timeout of the AWS Lambda function that invokes the handler.
   *
   * This function is shared by all triggers in the stack, so the largest value
   * among them is used. A trigger that doesn't set this counts as 15 minutes.
   *
   * To wait for a handler that runs longer than 15 minutes, set this and
   * `timeout` to at least how long the handler runs.
   *
   * @default Duration.minutes(15)
   */
  readonly providerTimeout?: Duration;
}

/**
 * The invocation type to apply to a trigger. This determines whether the trigger function should await the result of the to be triggered function or not.
 */
export enum InvocationType {
  /**
   * Invoke the function asynchronously. Send events that fail multiple times to the function's dead-letter queue (if one is configured).
   * The API response only includes a status code.
   */
  EVENT = 'Event',

  /**
   * Invoke the function synchronously. Keep the connection open until the function returns a response or times out.
   * The API response includes the function response and additional data.
   */
  REQUEST_RESPONSE = 'RequestResponse',

  /**
   *  Validate parameter values and verify that the user or role has permission to invoke the function.
   */
  DRY_RUN = 'DryRun',
}

/**
 * Props for `Trigger`.
 */
export interface TriggerProps extends TriggerOptions {
  /**
   * The AWS Lambda function of the handler to execute.
   */
  readonly handler: lambda.Function;

  /**
   * The invocation type to invoke the Lambda function with.
   *
   * @default RequestResponse
   */
  readonly invocationType?: InvocationType;

  /**
   * The timeout of the invocation call of the Lambda function to be triggered.
   *
   * @default Duration.minutes(2)
   */
  readonly timeout?: Duration;
}

/**
 * Triggers an AWS Lambda function during deployment.
 */
@noBoxStackTraces
export class Trigger extends Construct implements ITrigger {
  constructor(scope: Construct, id: string, props: TriggerProps) {
    super(scope, id);

    if (props.providerTimeout?.isUnresolved()) {
      throw new ValidationError(lit`TriggerProviderTimeoutUnresolved`, 'providerTimeout cannot be a token because the largest value across the triggers in the stack is used; use a concrete Duration', this);
    }

    // The provider is shared by all triggers in the stack, and only the first call creates it.
    // Its timeout is the largest providerTimeout of the triggers, where a trigger that doesn't
    // set it counts as the default.
    const newTimeouts = Box.fromArray<number>([]);
    const provider = TriggerProvider.getOrCreateProvider(this, 'AWSCDK.TriggerCustomResourceProvider', {
      timeout: Duration.seconds(Token.asNumber(newTimeouts.derive(seconds => Math.max(...seconds)))),
    });
    let timeouts = providerTimeouts.get(provider);
    if (timeouts === undefined) {
      timeouts = newTimeouts;
      providerTimeouts.set(provider, timeouts);
    }
    timeouts.push((props.providerTimeout ?? DEFAULT_PROVIDER_TIMEOUT).toSeconds());

    provider.addToRolePolicy({
      Effect: 'Allow',
      Action: ['lambda:InvokeFunction'],
      Resource: [`${props.handler.functionArn}:*`],
    });

    new CustomResource(this, 'Default', {
      resourceType: 'Custom::Trigger',
      serviceToken: provider.serviceToken,
      properties: {
        HandlerArn: props.handler.currentVersion.functionArn,
        InvocationType: props.invocationType ?? 'RequestResponse',
        Timeout: props.timeout?.toMilliseconds().toString() ?? Duration.minutes(2).toMilliseconds().toString(),
        ExecuteOnHandlerChange: props.executeOnHandlerChange ?? true,
      },
    });

    this.executeAfter(...props.executeAfter ?? []);
    this.executeBefore(...props.executeBefore ?? []);
  }

  public executeAfter(...scopes: Construct[]): void {
    Node.of(this).addDependency(...scopes);
  }

  public executeBefore(...scopes: Construct[]): void {
    for (const s of scopes) {
      Node.of(s).addDependency(this);
    }
  }
}

/**
 * Determines
 */
export enum TriggerInvalidation {
  /**
   * The trigger will be executed every time the handler (or its configuration)
   * changes. This is implemented by associated the trigger with the `currentVersion`
   * of the AWS Lambda function, which gets recreated every time the handler changes.
   */
  HANDLER_CHANGE = 'WHEN_FUNCTION_CHANGES',
}
