
// eslint-disable-next-line import/no-extraneous-dependencies
import { ApiCall } from '@aws-cdk/aws-custom-resource-sdk-adapter';

interface AwsApiInput {
  readonly service: string;
  readonly action: string;
  readonly parameters?: {
    [param: string]: any;
  };
  readonly apiVersion?: string;
  readonly catchErrorPattern?: string;
}

/**
 * Rejects an invocation that asks for a service or action other than the one
 * this target was configured with.
 *
 * The CDK construct sets ALLOWED_SERVICE and ALLOWED_ACTION when those values
 * are known at synth time, so the function only makes the call its target
 * defines.
 */
function assertAllowedCall(event: AwsApiInput) {
  const allowedService = process.env.ALLOWED_SERVICE;
  const allowedAction = process.env.ALLOWED_ACTION;

  if (allowedService && event.service !== allowedService) {
    throw new Error(`Service ${JSON.stringify(event.service)} is not allowed. This function only calls ${JSON.stringify(allowedService)}.`);
  }
  // The SDK command lookup ignores case, so the action check ignores case as well.
  if (allowedAction && event.action?.toLowerCase() !== allowedAction.toLowerCase()) {
    throw new Error(`Action ${JSON.stringify(event.action)} is not allowed. This function only calls ${JSON.stringify(allowedAction)}.`);
  }
}

export async function handler(event: AwsApiInput) {
  console.log('Event: %j', { ...event, ResponseURL: '...' });

  assertAllowedCall(event);

  const apiCall = new ApiCall(event.service, event.action);
  console.log(`AWS SDK V3: ${apiCall.v3PackageName}`);

  try {
    const response = await apiCall.invoke({
      parameters: event.parameters ?? {},
      apiVersion: event.apiVersion,
    });

    delete response.$metadata;
    console.log('Response: %j', response);
  } catch (error: any) {
    console.log(error);
    if (!event.catchErrorPattern || !new RegExp(event.catchErrorPattern).test(error.name)) {
      throw error;
    }
  }
}
