/* eslint-disable @cdklabs/no-throw-default-error */

/* eslint-disable max-len */

import * as cfnResponse from './cfn-response';
import * as consts from './consts';
import { invokeFunction, startExecution } from './outbound';
import { getEnv, log, parseJsonPayload } from './util';
import type { IsCompleteResponse, OnEventResponse } from '../types';

// use consts for handler names to compiler-enforce the coupling with construction code.
export = {
  [consts.FRAMEWORK_ON_EVENT_HANDLER_NAME]: cfnResponse.safeHandler(onEvent),
  [consts.FRAMEWORK_IS_COMPLETE_HANDLER_NAME]: cfnResponse.safeHandler(isComplete),
  [consts.FRAMEWORK_ON_TIMEOUT_HANDLER_NAME]: onTimeout,
};

/**
 * The main runtime entrypoint of the async custom resource lambda function.
 *
 * Any lifecycle event changes to the custom resources will invoke this handler, which will, in turn,
 * interact with the user-defined `onEvent` and `isComplete` handlers.
 *
 * This function will always succeed. If an error occurs, it is logged but an error is not thrown.
 *
 * @param cfnRequest - The cloudformation custom resource event.
 */
async function onEvent(cfnRequest: AWSLambda.CloudFormationCustomResourceEvent) {
  const sanitizedRequest = { ...cfnRequest, ResponseURL: '...' } as const;
  log('onEventHandler', sanitizedRequest);

  cfnRequest.ResourceProperties = cfnRequest.ResourceProperties || { };

  const onEventResult = await invokeUserFunction(consts.USER_ON_EVENT_FUNCTION_ARN_ENV, sanitizedRequest, cfnRequest.ResponseURL) as OnEventResponse;
  if (onEventResult?.NoEcho) {
    log('redacted onEvent returned:', cfnResponse.redactDataFromPayload(onEventResult));
  } else {
    log('onEvent returned:', onEventResult);
  }

  // merge the request and the result from onEvent to form the complete resource event
  // this also performs validation.
  const resourceEvent = createResponseEvent(cfnRequest, onEventResult);
  const sanitizedEvent = { ...resourceEvent, ResponseURL: '...' };
  if (onEventResult?.NoEcho) {
    log('redacted event:', cfnResponse.redactDataFromPayload(sanitizedEvent));
  } else {
    log('event:', sanitizedEvent);
  }

  // determine if this is an async provider based on whether we have an isComplete handler defined.
  // if it is not defined, then we are basically ready to return a positive response.
  if (!process.env[consts.USER_IS_COMPLETE_FUNCTION_ARN_ENV]) {
    return cfnResponse.submitResponse('SUCCESS', resourceEvent, { noEcho: resourceEvent.NoEcho });
  }

  // ok, we are not complete, so kick off the waiter workflow
  const waiter = {
    stateMachineArn: getEnv(consts.WAITER_STATE_MACHINE_ARN_ENV),
    input: JSON.stringify(resourceEvent),
  };

  log('starting waiter', {
    stateMachineArn: getEnv(consts.WAITER_STATE_MACHINE_ARN_ENV),
  });

  // kick off waiter state machine
  await startExecution(waiter);
}

// invoked a few times until `complete` is true or until it times out.
async function isComplete(event: AWSCDKAsyncCustomResource.IsCompleteRequest) {
  const sanitizedRequest = { ...event, ResponseURL: '...' } as const;
  if (event?.NoEcho) {
    log('redacted isComplete request', cfnResponse.redactDataFromPayload(sanitizedRequest));
  } else {
    log('isComplete', sanitizedRequest);
  }

  const isCompleteResult = await invokeUserFunction(consts.USER_IS_COMPLETE_FUNCTION_ARN_ENV, sanitizedRequest, event.ResponseURL) as IsCompleteResponse;
  if (event?.NoEcho) {
    log('redacted user isComplete returned:', cfnResponse.redactDataFromPayload(isCompleteResult));
  } else {
    log('user isComplete returned:', isCompleteResult);
  }

  // if we are not complete, return false, and don't send a response back.
  if (!isCompleteResult.IsComplete) {
    if (isCompleteResult.Data && Object.keys(isCompleteResult.Data).length > 0) {
      throw new Error('"Data" is not allowed if "IsComplete" is "False"');
    }

    // This must be the full event, it will be deserialized in `onTimeout` to send the response to CloudFormation
    throw new cfnResponse.Retry(JSON.stringify(event));
  }

  const response = {
    ...event,
    ...isCompleteResult,
    Data: {
      ...event.Data,
      ...isCompleteResult.Data,
    },
  };

  await cfnResponse.submitResponse('SUCCESS', response, { noEcho: event.NoEcho });
}

// invoked when completion retries are exhaused.
async function onTimeout(timeoutEvent: any) {
  // the timeout event carries the full isComplete request (including the presigned
  // ResponseURL) in `Cause`, so log the parsed request in sanitized form instead.
  let isCompleteRequest: AWSCDKAsyncCustomResource.IsCompleteRequest;
  try {
    isCompleteRequest = JSON.parse(JSON.parse(timeoutEvent.Cause).errorMessage);
  } catch (e: any) {
    // never log `Cause` or the parse error message: both can contain the
    // presigned ResponseURL (JSON.parse quotes part of its input in its message).
    // `Error` is the Step Functions error name (for example `States.Timeout`).
    const isObject = timeoutEvent && typeof timeoutEvent === 'object';
    const stepFunctionsError = isObject && typeof timeoutEvent.Error === 'string' ? timeoutEvent.Error : 'unknown';
    const summary = `timeoutHandler: cannot read the isComplete request from the timeout event (${e?.name ?? 'Error'}); Step Functions error: ${stepFunctionsError}; event keys: ${isObject ? Object.keys(timeoutEvent).join(', ') : typeof timeoutEvent}`;
    log(summary);
    throw new Error(summary);
  }
  const sanitizedRequest = { ...isCompleteRequest, ResponseURL: '...' };
  if (isCompleteRequest.NoEcho) {
    log('redacted timeoutHandler request', cfnResponse.redactDataFromPayload(sanitizedRequest));
  } else {
    log('timeoutHandler request', sanitizedRequest);
  }
  await cfnResponse.submitResponse('FAILED', isCompleteRequest, {
    reason: 'Operation timed out',
    noEcho: isCompleteRequest.NoEcho,
  });
}

async function invokeUserFunction<A extends { ResponseURL: '...' }>(functionArnEnv: string, sanitizedPayload: A, responseUrl: string) {
  const functionArn = getEnv(functionArnEnv);
  // an isComplete request carries the Data returned by onEvent
  const loggablePayload = (sanitizedPayload as { NoEcho?: boolean }).NoEcho
    ? cfnResponse.redactDataFromPayload(sanitizedPayload as OnEventResponse)
    : sanitizedPayload;
  log(`executing user function ${functionArn} with payload`, loggablePayload);

  // transient errors such as timeouts, throttling errors (429), and other
  // errors that aren't caused by a bad request (500 series) are retried
  // automatically by the JavaScript SDK.
  const resp = await invokeFunction({
    FunctionName: functionArn,

    // Cannot strip 'ResponseURL' here as this would be a breaking change even though the downstream CR doesn't need it
    Payload: JSON.stringify({ ...sanitizedPayload, ResponseURL: responseUrl }),
  });

  // the raw Payload is the user function's return value, which can carry NoEcho
  // Data (as bytes); the parsed value is logged by the caller, redacted when NoEcho
  // is set, so only the invocation metadata is logged here.
  log('user function response:', { ...resp, Payload: undefined }, typeof(resp));

  // ParseJsonPayload is very defensive. It should not be possible for `Payload`
  // to be anything other than a JSON encoded string (or intarray). Something weird is
  // going on if that happens. Still, we should do our best to survive it.
  const jsonPayload = parseJsonPayload(resp.Payload);
  if (resp.FunctionError) {
    log('user function threw an error:', resp.FunctionError);

    const errorMessage = jsonPayload.errorMessage || 'error';

    // parse function name from arn
    // arn:${Partition}:lambda:${Region}:${Account}:function:${FunctionName}
    const arn = functionArn.split(':');
    const functionName = arn[arn.length - 1];

    // append a reference to the log group.
    const message = [
      errorMessage,
      '',
      `Logs: /aws/lambda/${functionName}`, // cloudwatch log group
      '',
    ].join('\n');

    const e = new Error(message);

    // the output that goes to CFN is what's in `stack`, not the error message.
    // if we have a remote trace, construct a nice message with log group information
    if (jsonPayload.trace) {
      // skip first trace line because it's the message
      e.stack = [message, ...jsonPayload.trace.slice(1)].join('\n');
    }

    throw e;
  }

  return jsonPayload;
}

function createResponseEvent(cfnRequest: AWSLambda.CloudFormationCustomResourceEvent, onEventResult: OnEventResponse): AWSCDKAsyncCustomResource.IsCompleteRequest {
  //
  // validate that onEventResult always includes a PhysicalResourceId

  onEventResult = onEventResult || { };

  // if physical ID is not returned, we have some defaults for you based
  // on the request type.
  const physicalResourceId = onEventResult.PhysicalResourceId || defaultPhysicalResourceId(cfnRequest);

  // if we are in DELETE and physical ID was changed, it's an error.
  if (cfnRequest.RequestType === 'Delete' && physicalResourceId !== cfnRequest.PhysicalResourceId) {
    throw new Error(`DELETE: cannot change the physical resource ID from "${cfnRequest.PhysicalResourceId}" to "${onEventResult.PhysicalResourceId}" during deletion`);
  }

  // if we are in UPDATE and physical ID was changed, it's a replacement (just log)
  if (cfnRequest.RequestType === 'Update' && physicalResourceId !== cfnRequest.PhysicalResourceId) {
    log(`UPDATE: changing physical resource ID from "${cfnRequest.PhysicalResourceId}" to "${onEventResult.PhysicalResourceId}"`);
  }

  // merge request event and result event (result prevails).
  return {
    ...cfnRequest,
    ...onEventResult,
    PhysicalResourceId: physicalResourceId,
  };
}

/**
 * Calculates the default physical resource ID based in case user handler did
 * not return a PhysicalResourceId.
 *
 * For "CREATE", it uses the RequestId.
 * For "UPDATE" and "DELETE" and returns the current PhysicalResourceId (the one provided in `event`).
 */
function defaultPhysicalResourceId(req: AWSLambda.CloudFormationCustomResourceEvent): string {
  switch (req.RequestType) {
    case 'Create':
      return req.RequestId;

    case 'Update':
    case 'Delete':
      return req.PhysicalResourceId;

    default:
      throw new Error(`Invalid "RequestType" in request "${JSON.stringify(req)}"`);
  }
}
