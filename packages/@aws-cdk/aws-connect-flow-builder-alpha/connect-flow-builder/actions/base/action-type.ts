/**
 * The flow language type of an action.
 *
 * The enum member values are verbatim the strings emitted in the flow
 * language JSON. Members are added as actions are modelled by this library, so
 * this enum is not yet an exhaustive list of the action types Amazon Connect Customer
 * supports. For an action that has no construct yet, author the flow language
 * by hand and pass it straight to the `content` of `CfnContactFlow`.
 *
 * @see https://docs.aws.amazon.com/connect/latest/adminguide/flow-language-actions.html
 */
export enum ActionType {
  /**
   * Links a customer profile to the contact running the flow.
   */
  ASSOCIATE_CONTACT_TO_CUSTOMER_PROFILE = 'AssociateContactToCustomerProfile',

  /**
   * Asks a chat customer to sign in with Amazon Cognito.
   */
  AUTHENTICATE_PARTICIPANT = 'AuthenticateParticipant',

  /**
   * Branches on whether the contact arrived inside a set of hours of operation.
   */
  CHECK_HOURS_OF_OPERATION = 'CheckHoursOfOperation',

  /**
   * Branches on one real time metric about a queue.
   */
  CHECK_METRIC_DATA = 'CheckMetricData',

  /**
   * Branches on what answered an outbound call — a person or a voicemail.
   */
  CHECK_OUTBOUND_CALL_STATUS = 'CheckOutboundCallStatus',

  /**
   * Branches on whether a customer profile belongs to a segment.
   */
  CHECK_SEGMENT_MEMBERSHIP_FOR_CUSTOMER_PROFILE = 'CheckSegmentMembershipForCustomerProfile',

  /**
   * Branches on what Amazon Connect Voice ID made of the caller's voice.
   */
  CHECK_VOICE_ID = 'CheckVoiceId',

  /**
   * Compares a value against a series of conditions and branches accordingly.
   */
  COMPARE = 'Compare',

  /**
   * Places the outbound call an outbound contact was created to make.
   */
  COMPLETE_OUTBOUND_CALL = 'CompleteOutboundCall',

  /**
   * Hands the conversation to an Agentic CX application and branches when it
   * asks to escalate.
   */
  CONNECT_PARTICIPANT_WITH_AGENTIC_CX = 'ConnectParticipantWithAgenticCX',

  /**
   * Hands the conversation to an Amazon Lex bot and branches on the intent the
   * bot recognised.
   */
  CONNECT_PARTICIPANT_WITH_LEX_BOT = 'ConnectParticipantWithLexBot',

  /**
   * Creates a callback contact, so the customer can hang up and be called back.
   */
  CREATE_CALLBACK_CONTACT = 'CreateCallbackContact',

  /**
   * Opens a case in Amazon Connect Cases from a template.
   */
  CREATE_CASE = 'CreateCase',

  /**
   * Creates a new contact, such as an email, to be sent by the next action.
   */
  CREATE_CONTACT = 'CreateContact',

  /**
   * Creates a customer profile in Amazon Connect Customer Profiles.
   */
  CREATE_CUSTOMER_PROFILE = 'CreateCustomerProfile',

  /**
   * Turns the current chat into a persistent chat that carries on from an
   * earlier one.
   */
  CREATE_PERSISTENT_CONTACT_ASSOCIATION = 'CreatePersistentContactAssociation',

  /**
   * Creates a task contact, which runs a flow of its own.
   */
  CREATE_TASK = 'CreateTask',

  /**
   * Starts an Amazon Q in Connect session for the contact.
   */
  CREATE_WISDOM_SESSION = 'CreateWisdomSession',

  /**
   * Takes a queued contact out of its queue and places it in another one.
   */
  DEQUEUE_CONTACT_AND_TRANSFER_TO_QUEUE = 'DequeueContactAndTransferToQueue',

  /**
   * Ends the contact.
   */
  DISCONNECT_PARTICIPANT = 'DisconnectParticipant',

  /**
   * Draws a random number and branches on it, so a share of contacts can be
   * sent down each branch.
   */
  DISTRIBUTE_BY_PERCENTAGE = 'DistributeByPercentage',

  /**
   * Stops running the flow without ending the contact.
   */
  END_FLOW_EXECUTION = 'EndFlowExecution',

  /**
   * Returns from a flow module to the flow that invoked it.
   */
  END_FLOW_MODULE_EXECUTION = 'EndFlowModuleExecution',

  /**
   * Looks up records in a data table by their primary attribute values.
   */
  EVALUATE_DATA_TABLE_VALUES = 'EvaluateDataTableValues',

  /**
   * Reads calculated attributes of a customer profile into the flow.
   */
  GET_CALCULATED_ATTRIBUTES_FOR_CUSTOMER_PROFILE = 'GetCalculatedAttributesForCustomerProfile',

  /**
   * Finds an existing case and makes its fields available to the rest of the
   * flow.
   */
  GET_CASE = 'GetCase',

  /**
   * Finds the case a contact is linked to.
   */
  GET_CASE_ID = 'GetCaseId',

  /**
   * Finds a customer profile and makes its fields available to the rest of the
   * flow.
   */
  GET_CUSTOMER_PROFILE = 'GetCustomerProfile',

  /**
   * Reads one object belonging to a customer profile — an asset, an order or a
   * case — into the flow.
   */
  GET_CUSTOMER_PROFILE_OBJECT = 'GetCustomerProfileObject',

  /**
   * Gets recommendations for a customer profile from a recommender.
   */
  GET_CUSTOMER_PROFILE_RECOMMENDATIONS = 'GetCustomerProfileRecommendations',

  /**
   * Fetches every real time metric about a queue and makes them available to
   * the rest of the flow.
   */
  GET_METRIC_DATA = 'GetMetricData',

  /**
   * Fetches the delivery status of a communication a campaign sent.
   */
  GET_OUTBOUND_COMMUNICATION_STATUS = 'GetOutboundCommunicationStatus',

  /**
   * Plays a message and collects the participant's key presses, either
   * branching on a single key or storing a multi digit entry.
   */
  GET_PARTICIPANT_INPUT = 'GetParticipantInput',

  /**
   * Invokes a tool from an external application integration.
   */
  INVOKE_EXTERNAL_TOOL = 'InvokeExternalTool',

  /**
   * Runs a flow module and carries on with this flow afterwards.
   */
  INVOKE_FLOW_MODULE = 'InvokeFlowModule',

  /**
   * Invokes an AWS Lambda function and makes its response available to the flow.
   */
  INVOKE_LAMBDA_FUNCTION = 'InvokeLambdaFunction',

  /**
   * Lists the records in a data table that match a set of primary values.
   */
  LIST_DATA_TABLE_VALUES = 'ListDataTableValues',

  /**
   * Loads content stored with the contact, such as its email message.
   */
  LOAD_CONTACT_CONTENT = 'LoadContactContent',

  /**
   * Loads the result of an asynchronously invoked external tool.
   */
  LOAD_EXTERNAL_TOOL_RESULT = 'LoadExternalToolResult',

  /**
   * Loads the result of an asynchronously invoked AWS Lambda function.
   */
  LOAD_LAMBDA_FUNCTION_RESULT = 'LoadLambdaFunctionResult',

  /**
   * Repeats part of a flow a fixed number of times.
   */
  LOOP = 'Loop',

  /**
   * Plays or sends a message to a participant.
   */
  MESSAGE_PARTICIPANT = 'MessageParticipant',

  /**
   * Plays a series of messages over and over while the contact waits.
   */
  MESSAGE_PARTICIPANT_ITERATIVELY = 'MessageParticipantIteratively',

  /**
   * Offers a queued contact to one specific agent.
   */
  OFFER_CONTACT_TO_AGENT = 'OfferContactToAgent',

  /**
   * Queues an outbound call to a campaign participant.
   */
  PUT_DIAL_REQUEST = 'PutDialRequest',

  /**
   * Queues a Lambda invocation for a campaign participant.
   */
  PUT_LAMBDA_INVOKE_REQUEST = 'PutLambdaInvokeRequest',

  /**
   * Renders a message template so the next action can send it.
   */
  RENDER_MESSAGE_TEMPLATE = 'RenderMessageTemplate',

  /**
   * Takes a paused contact out of the paused state.
   */
  RESUME_CONTACT = 'ResumeContact',

  /**
   * Sends an email rendered from a message template.
   */
  SEND_OUTBOUND_EMAIL = 'SendOutboundEmail',

  /**
   * Sends an SMS message rendered from a message template.
   */
  SEND_SMS = 'SendSMS',

  /**
   * Sends a WhatsApp message rendered from a message template.
   */
  SEND_WHATS_APP_MESSAGE = 'SendWhatsAppMessage',

  /**
   * Shows a step-by-step guide to an agent or a web form to a customer, and
   * branches on what they did with it.
   */
  SHOW_VIEW = 'ShowView',

  /**
   * Starts processing the messages already exchanged on the contact.
   */
  START_EXISTING_MESSAGE_PROCESSING = 'StartExistingMessageProcessing',

  /**
   * Starts an outbound SMS conversation as a new contact.
   */
  START_OUTBOUND_CHAT_CONTACT = 'StartOutboundChatContact',

  /**
   * Sends an email as the contact a `CreateContact` action created.
   */
  START_OUTBOUND_EMAIL_CONTACT = 'StartOutboundEmailContact',

  /**
   * Starts streaming the call's audio to Amazon Connect Voice ID.
   */
  START_VOICE_ID_STREAM = 'StartVoiceIdStream',

  /**
   * Sets user-defined tags on the contact.
   */
  TAG_CONTACT = 'TagContact',

  /**
   * Ends the flow and hands the customer straight to an agent.
   */
  TRANSFER_CONTACT_TO_AGENT = 'TransferContactToAgent',

  /**
   * Places the contact in the queue it is currently targeting.
   */
  TRANSFER_CONTACT_TO_QUEUE = 'TransferContactToQueue',

  /**
   * Calls an external phone number and joins it to the contact.
   */
  TRANSFER_PARTICIPANT_TO_THIRD_PARTY = 'TransferParticipantToThirdParty',

  /**
   * Hands the contact over to another flow, which runs the rest of the contact.
   */
  TRANSFER_TO_FLOW = 'TransferToFlow',

  /**
   * Removes user-defined tags from the contact.
   */
  UNTAG_CONTACT = 'UntagContact',

  /**
   * Writes fields onto an existing case in Amazon Connect Cases.
   */
  UPDATE_CASE = 'UpdateCase',

  /**
   * Sets attributes on the contact, readable by later actions and by the agent.
   */
  UPDATE_CONTACT_ATTRIBUTES = 'UpdateContactAttributes',

  /**
   * Sets the number a callback contact will be placed to.
   */
  UPDATE_CONTACT_CALLBACK_NUMBER = 'UpdateContactCallbackNumber',

  /**
   * Sets the contact's own fields — its name, description, language, customer id,
   * references, Voice ID configuration and Wisdom session.
   */
  UPDATE_CONTACT_DATA = 'UpdateContactData',

  /**
   * Points the contact's event hooks at other flows, so that whisper, hold and
   * queue events run flows of their own.
   */
  UPDATE_CONTACT_EVENT_HOOKS = 'UpdateContactEventHooks',

  /**
   * Sends each chat message through a Lambda function before it is delivered.
   */
  UPDATE_CONTACT_MEDIA_PROCESSING = 'UpdateContactMediaProcessing',

  /**
   * Starts or stops sending the customer's audio to a Kinesis video stream.
   */
  UPDATE_CONTACT_MEDIA_STREAMING_BEHAVIOR = 'UpdateContactMediaStreamingBehavior',

  /**
   * Sets recording and Contact Lens analytics for one channel at a time,
   * including chat analytics the older `UpdateContactRecordingBehavior` action
   * cannot reach.
   */
  UPDATE_CONTACT_RECORDING_AND_ANALYTICS_BEHAVIOR = 'UpdateContactRecordingAndAnalyticsBehavior',

  /**
   * Sets which participants are recorded, and how Contact Lens analyses the
   * recording.
   */
  UPDATE_CONTACT_RECORDING_BEHAVIOR = 'UpdateContactRecordingBehavior',

  /**
   * Moves a queued contact up or down its queue, by priority or by adjusting
   * the time it appears to have waited.
   */
  UPDATE_CONTACT_ROUTING_BEHAVIOR = 'UpdateContactRoutingBehavior',

  /**
   * Sets the routing steps that decide which agents a queued contact may be
   * offered to, and for how long.
   */
  UPDATE_CONTACT_ROUTING_CRITERIA = 'UpdateContactRoutingCriteria',

  /**
   * Sets the queue the contact will be placed in, without placing it there.
   */
  UPDATE_CONTACT_TARGET_QUEUE = 'UpdateContactTargetQueue',

  /**
   * Associates a task template with the current contact.
   */
  UPDATE_CONTACT_TASK_TEMPLATE = 'UpdateContactTaskTemplate',

  /**
   * Sets the Amazon Polly voice that speaks to the customer.
   */
  UPDATE_CONTACT_TEXT_TO_SPEECH_VOICE = 'UpdateContactTextToSpeechVoice',

  /**
   * Writes fields to the customer profile the contact is already linked to.
   */
  UPDATE_CUSTOMER_PROFILE = 'UpdateCustomerProfile',

  /**
   * Sets attributes on the running flow, which do not leave it.
   */
  UPDATE_FLOW_ATTRIBUTES = 'UpdateFlowAttributes',

  /**
   * Turns flow logging on or off for the rest of the contact.
   */
  UPDATE_FLOW_LOGGING_BEHAVIOR = 'UpdateFlowLoggingBehavior',

  /**
   * Stops the contact's previous participants from observing it.
   */
  UPDATE_PREVIOUS_CONTACT_PARTICIPANT_STATE = 'UpdatePreviousContactParticipantState',

  /**
   * Creates or updates records in a data table.
   */
  UPSERT_DATA_TABLE_VALUES = 'UpsertDataTableValues',

  /**
   * Pauses the flow until its time limit runs out or an event happens.
   */
  WAIT = 'Wait',
}

/**
 * A condition under which an action follows its error transition.
 *
 * Not every action supports every error type; each action documents the ones
 * it can raise.
 *
 * @see https://docs.aws.amazon.com/connect/latest/APIReference/flow-language-actions.html#flow-language-actions-transitions
 */
export enum ActionErrorType {
  /**
   * A catch-all for any error the action raises that has no more specific
   * transition configured.
   */
  NO_MATCHING_ERROR = 'NoMatchingError',

  /**
   * No configured condition matched the compared value.
   */
  NO_MATCHING_CONDITION = 'NoMatchingCondition',

  /**
   * The supplied phone number was not valid.
   */
  INVALID_PHONE_NUMBER = 'InvalidPhoneNumber',

  /**
   * The participant did not provide input within the configured time limit.
   */
  INPUT_TIME_LIMIT_EXCEEDED = 'InputTimeLimitExceeded',

  /**
   * The connection was not established within the configured time limit.
   */
  CONNECTION_TIME_LIMIT_EXCEEDED = 'ConnectionTimeLimitExceeded',

  /**
   * The call could not be placed.
   */
  CALL_FAILED = 'CallFailed',

  /**
   * The target queue had already reached its configured capacity.
   */
  QUEUE_AT_CAPACITY = 'QueueAtCapacity',

  /**
   * The participant could not be found.
   */
  PARTICIPANT_NOT_FOUND = 'ParticipantNotFound',

  /**
   * The supplied callback number was not valid.
   */
  INVALID_CALLBACK_NUMBER = 'InvalidCallbackNumber',

  /**
   * The supplied callback number could not be dialled.
   */
  CALLBACK_NUMBER_NOT_DIALABLE = 'CallbackNumberNotDialable',

  /**
   * The action does not apply to the channel the contact arrived on — a voice
   * setting reached on a chat contact, or the other way around.
   *
   * A contact flow can serve both channels, so an action that configures only
   * one of them has to say where a contact on the other channel goes next.
   */
  CHANNEL_MISMATCH = 'ChannelMismatch',

  /**
   * The in-flight chat redaction settings could not be applied, so messages
   * would reach the agent unredacted.
   */
  IN_FLIGHT_REDACTION_CONFIGURATION_FAILED = 'InFlightRedactionConfigurationFailed',

  /**
   * The case was created or found, but could not be linked to the contact.
   *
   * Only the case actions raise this, and only when they were asked to link the
   * case to the contact. Amazon Connect Customer rejects a flow that handles this error
   * on a case action that was not.
   */
  CONTACT_NOT_LINKED = 'ContactNotLinked',

  /**
   * More than one case matched, so the action could not tell which one was
   * meant.
   */
  MULTIPLE_FOUND = 'MultipleFound',

  /**
   * No case matched.
   */
  NONE_FOUND = 'NoneFound',

  /**
   * More than one customer profile matched, so the action could not tell which
   * one was meant.
   *
   * The Customer Profiles actions spell this error differently from the case
   * actions, which raise `MULTIPLE_FOUND`. Amazon Connect Customer rejects the case
   * spelling on a profile action and the profile spelling on a case action, so
   * the two cannot be merged.
   */
  MULTIPLE_FOUND_ERROR = 'MultipleFoundError',

  /**
   * No customer profile matched.
   *
   * The profile spelling of `NONE_FOUND` — see `MULTIPLE_FOUND_ERROR`.
   */
  NONE_FOUND_ERROR = 'NoneFoundError',

  /**
   * The asynchronous work the action is waiting on has not finished yet.
   *
   * Raised by `LoadLambdaFunctionResult` while the function is still running.
   * Route it to a `Wait` that loops back, to poll until the result is ready.
   */
  IN_PROGRESS = 'InProgress',

  /**
   * The message template could not be rendered, for example because an
   * attribute it uses has no value.
   */
  TEMPLATE_RENDERING_ERROR = 'TemplateRenderingError',

  /**
   * The action's own time limit ran out before it finished.
   *
   * Raised by `ShowView` when nobody submitted the view within its invocation
   * time limit. Distinct from `INPUT_TIME_LIMIT_EXCEEDED`, which is what
   * `GetParticipantInput` raises; Amazon Connect Customer rejects each spelling on the
   * other action.
   */
  TIME_LIMIT_EXCEEDED = 'TimeLimitExceeded',
}
