# Amazon Connect Customer Flow Builder Construct Library
<!--BEGIN STABILITY BANNER-->

---

![cdk-constructs: Experimental](https://img.shields.io/badge/cdk--constructs-experimental-important.svg?style=for-the-badge)

> The APIs of higher level constructs in this module are experimental and under active development.
> They are subject to non-backward compatible changes or removal in any future version. These are
> not subject to the [Semantic Versioning](https://semver.org/) model and breaking changes will be
> announced in the release notes. This means that while you may use them, you may need to update
> your source code when upgrading to a newer version of this package.

---

<!--END STABILITY BANNER-->

This library builds the content of Amazon Connect Customer [contact flows and flow
modules](https://docs.aws.amazon.com/connect/latest/adminguide/connect-contact-flows.html).
A flow's behaviour is described by a document in the Connect Customer
[flow language](https://docs.aws.amazon.com/connect/latest/devguide/flow-language-actions.html).
You build that document out of action constructs, and pass the result to the
`content` of a `CfnContactFlow` or `CfnContactFlowModule` from
`aws-cdk-lib/aws-connect`.

```ts nofixture
import * as connect from 'aws-cdk-lib/aws-connect';
import * as connectflows from '@aws-cdk/aws-connect-flow-builder-alpha';
```

## Contact flows

A contact flow defines how a contact is handled: the prompts the customer
hears, the branching logic, and where the contact is routed. Wire actions
together, then render the graph starting from the first action with
`FlowContent.forFlow`:

```ts
declare const instance: connect.CfnInstance;

const end = new connectflows.DisconnectParticipant(this, 'End');

const greeting = new connectflows.MessageParticipant(this, 'Greeting', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Thanks for calling.')),
});
greeting.next(end);

new connect.CfnContactFlow(this, 'InboundFlow', {
  instanceArn: instance.attrArn,
  name: 'inbound',
  type: 'CONTACT_FLOW',
  content: connectflows.FlowContent.forFlow(greeting).render(),
});
```

`render` returns the flow language document as a string. It is resolved at
synthesis, so transitions you add after creating the `CfnContactFlow` are still
included. The flow's name, type, state, description and tags are set on
`CfnContactFlow` as usual.

A flow you already have as flow language, for example one exported from the
flow designer, needs no builder: pass the JSON string to `content` directly.
That is also the way to use an action this library doesn't model yet.

## Viewing and editing a deployed flow

A flow deployed this way can be opened in the flow designer. The library doesn't
write the designer's layout metadata, so the blocks may open on top of each
other; use the designer's **Auto arrange** button to lay them out.

The CDK app owns the flow. An edit saved in the flow designer is overwritten,
without warning, the next time the stack is deployed, so make changes in code.

## Flow modules

A flow module is a reusable piece of flow logic that contact flows invoke with
`InvokeFlowModule`. Its content is built the same way, starting with
`FlowContent.forModule`:

```ts
declare const instance: connect.CfnInstance;
declare const start: connectflows.NonTerminalAction;

new connect.CfnContactFlowModule(this, 'AuthModule', {
  instanceArn: instance.attrArn,
  name: 'authenticate-caller',
  content: connectflows.FlowContent.forModule(start).render(),
});
```

Connect Customer requires a module's content to declare the interface it presents
to the flows that invoke it, and rejects that declaration in a contact flow.
`forModule` adds it for you: a module built this way exposes the two branches
the flow designer gives a module by default, `Success` and `Error`, and takes no
inputs. Declaring custom inputs, outputs and branches is not supported yet; write
the module's content by hand if you need them, and route the branches it
declares with `InvokeFlowModule.when`.

## Actions

An action is one step in a flow. Each action in the flow language has a
construct of the same name, and the flow is the graph you build by wiring them
together. You pass only the first action to `FlowContent`; the rest are
collected by following the transitions out of it. Identifiers, `NextAction`
references and the flat `Actions` array are generated.

There are two kinds of action. A *terminal* action, such as
`DisconnectParticipant` or `EndFlowExecution`, ends the flow and has no
transitions. Every other action continues the flow and needs a default
transition, set with `next`:

```ts
const end = new connectflows.DisconnectParticipant(this, 'End');

const message = new connectflows.MessageParticipant(this, 'Message', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Please hold.')),
});
message.next(end);
```

An action's identifier is its name in the flow language and in Connect Customer's
flow logs. By default it is the construct id, so `Greeting` above is identified
as `Greeting`, and it stays the same when the construct moves to another scope.
Characters Connect Customer doesn't accept in an identifier are dropped. Two
actions in one flow with the same construct id fail at synthesis; give one of
them an `identifier`. Set `identifier` too for a name of your own, for example
one carried over from a flow built in the flow designer, or for an action you
refer to in log queries or alarms, so that renaming the construct doesn't change
it:

```ts
new connectflows.MessageParticipant(this, 'Greeting', {
  identifier: 'Greeting-Main',
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Thanks for calling.')),
});
```

### Static and dynamic values

Most action parameters take a `ParameterValue`, which is either a literal or a
reference to data resolved at contact time:

```ts
declare const end: connectflows.DisconnectParticipant;

const greeting = new connectflows.MessageParticipant(this, 'Greeting', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Hello $.Attributes.firstName, welcome back.')),
});
greeting.next(end);
```

`ParameterValue.fromString` and `fromNumber` build literals, and `fromJsonPath` builds a
reference to anything resolved at contact time: `$.Attributes.<name>` for a contact
attribute, `$.External.<key>` for a Lambda result, `$.ContactId`, and so on. A literal
string may also embed references, as the greeting above does.

Time limits, delays and timeouts take a `DurationValue` the same way: a fixed
`Duration`, or a reference to a number resolved at contact time. A reference
names the unit it holds:

```ts
declare const end: connectflows.DisconnectParticipant;

const details = new connectflows.ShowView(this, 'TakeDetails', {
  viewId: connectflows.ViewValue.fromString('DetailView'),
  invocationTimeLimit: connectflows.DurationValue.secondsFromJsonPath('$.Attributes.viewTimeoutSeconds'),
});
details.next(end);
```

Synthesis fails if the unit isn't the one the parameter reads, which each
parameter's documentation gives. Connect Customer accepts a reference for some of
these parameters and rejects it for others, at deployment.

### Branching

`Compare` evaluates a series of conditions against one value and takes the
first that matches. When nothing matches, the flow follows `next`:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const goldQueue: connectflows.MessageParticipant;

const branch = new connectflows.Compare(this, 'CheckTier', {
  comparisonValue: connectflows.ParameterValue.fromJsonPath('$.Attributes.tier'),
});
branch.when(connectflows.Condition.isEqualTo('gold'), goldQueue);
branch.next(end);
```

A `Compare` needs at least one condition. One with nothing to compare against
fails at synthesis time, because Connect Customer rejects it.

A `Compare` can also test several values at once. Give each condition the
value it tests as a second argument, combine them with `Condition.and` or
`Condition.or`, and leave out `comparisonValue`:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const priority: connectflows.MessageParticipant;

const tier = connectflows.ParameterValue.fromJsonPath('$.Attributes.tier');
const age = connectflows.ParameterValue.fromJsonPath('$.Attributes.age');

const check = new connectflows.Compare(this, 'CheckCustomer');
check.when(connectflows.Condition.and(
  connectflows.Condition.isEqualTo('gold', tier),
  connectflows.Condition.numberGreaterThan(18, age),
), priority);
check.next(end);
```

To test whether a value is set, or whether a map has a key, use
`Condition.exists` and `Condition.keyExists`. Combined with `and` or `or`, each
names the value it tests; on their own, they test `comparisonValue`:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const member: connectflows.MessageParticipant;

const check = new connectflows.Compare(this, 'CheckMember');
check.when(connectflows.Condition.and(
  connectflows.Condition.exists(connectflows.ParameterValue.fromJsonPath('$.Attributes.loyaltyId')),
  connectflows.Condition.keyExists('vip', connectflows.ParameterValue.fromJsonPath('$.Attributes.preferences')),
), member);
check.next(end);
```

Connect Customer supports combined conditions only on instances where enhanced
compare conditions are enabled, and rejects the flow at deployment elsewhere.
Each `and` or `or` takes between 2 and 10 conditions, which cannot themselves be
combined, and a `Compare` takes up to 10 of them. A `Compare` uses either simple
or combined conditions, not both, and synthesis fails if they are mixed.

### Sending a share of contacts down a different path

`DistributeByPercentage` splits traffic rather than branching on anything about
the contact, which is how you try a new path on a slice of your callers:

```ts
declare const currentFlow: connectflows.MessageParticipant;
declare const newFlow: connectflows.MessageParticipant;

const split = new connectflows.DistributeByPercentage(this, 'Split');
split.addBranch(10, newFlow);
split.next(currentFlow);
```

Each `addBranch` takes its percentage out of the whole, and whatever is left over
follows `next` — so the example above sends 10% of contacts to `newFlow` and the
other 90% to `currentFlow`. The split is a draw per contact rather than a strict
rotation, so over a handful of contacts the shares will not match and over many
they will. Branches can claim at most 99% between them, because Connect Customer
always leaves some share for `next`.

### Looping back to an earlier action

A transition can point at an action *earlier* in the flow, including the one the
flow starts at. This is how you build a retry: the menu falls through to a
message, which goes back to the menu.

```ts
declare const sales: connectflows.MessageParticipant;

const menu = new connectflows.GetParticipantInput(this, 'Menu', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Press 1 for sales.')),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(5)),
});
const retry = new connectflows.MessageParticipant(this, 'Retry', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Sorry, I did not get that.')),
});

menu.whenDtmf('1', sales);
menu.next(retry);
retry.next(menu); // back to the menu
```

Each action is written to the flow document once no matter how many transitions
point at it, so a cycle is not a problem to build or to deploy.

Nothing stops you writing a loop with no way out, though. Connect Customer will
accept it, and the contact will go round it until the service's own limits end
the call. Always give a loop an escape.

`Loop` is the escape: it counts the passes for you and sends the contact down a
different branch once they run out. Both branches are required, so a `Loop` that
never terminates is not something you can express:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const menu: connectflows.GetParticipantInput;
declare const giveUp: connectflows.MessageParticipant;

const retry = new connectflows.Loop(this, 'RetryMenu', { loopCount: 3 });
retry.whenLooping(menu);   // back round for another go
retry.whenDoneLooping(giveUp);
retry.next(end);
```

Send the fall-through of the section being repeated to the `Loop`, not the other
way round: the `Loop` is what decides whether to go again. `loopCount` is between
0 and 100.

### Collecting input from a participant

`GetParticipantInput` plays a message and collects the participant's key
presses. Left in its default mode it collects a single key press and branches on
it, with one branch per key:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const sales: connectflows.MessageParticipant;
declare const support: connectflows.MessageParticipant;

const menu = new connectflows.GetParticipantInput(this, 'Menu', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Press 1 for sales, 2 for support.')),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(5)),
});
menu.whenDtmf('1', sales);
menu.whenDtmf('2', support);
menu.next(end);
```

A key press matching no branch follows `next`, as does the participant pressing
nothing at all — handle the latter separately with
`ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED`, described under
[handling errors](#handling-errors).

Set `storeInput` to collect a multi digit entry instead. The entry is written to
the `$.StoredCustomerInput` attribute, which later actions read with
`ParameterValue.fromJsonPath('$.StoredCustomerInput')`, and `validation` becomes
required:

```ts
declare const end: connectflows.DisconnectParticipant;

const phone = new connectflows.GetParticipantInput(this, 'CallbackNumber', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Enter the number to call you back on.')),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(20)),
  storeInput: true,
  validation: connectflows.ParticipantInputValidation.internationalPhoneNumber(),
});
phone.next(end);
phone.addErrorTransition(connectflows.ActionErrorType.INVALID_PHONE_NUMBER, end);
```

`ParticipantInputValidation.maximumLength` accepts an arbitrary entry of up to a
given number of digits, and is the only validation that can be combined with
encryption and with the DTMF collection settings. Encrypting the entry keeps
sensitive input out of the contact record in plain text:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const publicKey: string;

const card = new connectflows.GetParticipantInput(this, 'CardNumber', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Enter your card number, then press pound.')),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(30)),
  storeInput: true,
  validation: connectflows.ParticipantInputValidation.maximumLength(16),
  interdigitTimeLimit: connectflows.DurationValue.of(Duration.seconds(3)),
  encryption: {
    encryptionKeyId: connectflows.ParameterValue.fromString('a1b2c3d4-5678-90ab-cdef-EXAMPLE11111'),
    key: connectflows.ParameterValue.fromString(publicKey),
  },
});
card.next(end);
```

Storing the input is only supported on voice contacts, and the two modes are
mutually exclusive: Connect Customer rejects a flow that puts `whenDtmf` on a
storing input, or a storing property on a branching one.

### Letting a bot handle the conversation

`ConnectParticipantWithLexBot` hands the conversation to an Amazon Lex bot. The
bot plays the opening message, conducts the conversation, and gives the flow back
once it has matched an intent — so instead of a menu of key presses the customer
says what they want. Route each intent with `whenIntent`:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const checkBalance: connectflows.InvokeLambdaFunction;
declare const transferToAgent: connectflows.TransferContactToQueue;

const bot = new connectflows.ConnectParticipantWithLexBot(this, 'AskWhatTheyWant', {
  bot: connectflows.LexBot.v2(connectflows.BotAliasValue.fromString(
    'arn:aws:lex:us-east-1:111122223333:bot-alias/ABCDEFGHIJ/TSTALIASID',
  )),
  message: connectflows.LexBotMessage.text(connectflows.ParameterValue.fromString('In a few words, what can I help you with?')),
  sessionAttributes: {
    customerName: connectflows.ParameterValue.fromJsonPath('$.Attributes.firstName'),
  },
  chatTimeout: connectflows.DurationValue.of(Duration.minutes(5)),
});
bot.whenIntent('CheckBalance', checkBalance);
bot.whenIntent('SpeakToAgent', transferToAgent);
bot.next(end);
```

The slot values the bot filled are readable afterwards with
`ParameterValue.fromJsonPath('$.External.<key>')`, and `sessionAttributes` is how the flow tells the bot
what it already knows. `LexBot.v2` names the bot by the ARN of one of its
aliases, which carries the locale and version with it; `LexBot.v1` takes the
older bot name, Region and alias for a bot that has not been migrated. Amazon
Connect accepts exactly one of the two, which is why they are factory methods
rather than properties.

The opening message works like `MessageParticipant` — exactly one of `promptId`,
`text`, `ssml` or `media`. There is a fifth choice, `initializationMessage`, that
sends a message straight to the bot instead of to the participant, priming it so
the conversation starts partway through; the participant hears the bot's reply
rather than the message itself. Connect Customer rejects an action that sets none
of the five, or more than one.

`chatTimeout` gives up on a chat participant who has gone quiet, raising
`ActionErrorType.INPUT_TIME_LIMIT_EXCEEDED`. It applies to chat only, must be
between one minute and seven days, and cannot be resolved per contact.

### Showing a view to an agent or a customer

`ShowView` shows a view — a step-by-step guide in the agent workspace, or a form
to a customer in chat — and waits for it to be submitted. The branches are the
view's own actions, usually the name of the button that was pressed, so they are
given as plain conditions rather than as named methods:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const openCase: connectflows.CreateCase;

const guide = new connectflows.ShowView(this, 'TakeDetails', {
  viewId: connectflows.ViewValue.fromString('DetailView'),
  invocationTimeLimit: connectflows.DurationValue.of(Duration.minutes(5)),
  viewData: {
    Heading: connectflows.ParameterValue.fromString('What can we help with?'),
    CustomerName: connectflows.ParameterValue.fromJsonPath('$.Attributes.firstName'),
  },
  hideResponseFromTranscript: true,
});
guide.when(connectflows.Condition.isEqualTo('Submit'), openCase);
guide.next(end);
```

`viewData` is free-form: the keys are whatever the view's own schema calls for,
and they are passed through as given. What the participant entered is readable
afterwards with `ParameterValue.fromJsonPath('$.External.<key>')`.

`invocationTimeLimit` is required and must be between one second and six days; a
view nobody submitted in time raises `ActionErrorType.TIME_LIMIT_EXCEEDED`. Set
`hideResponseFromTranscript` on a view that collects anything sensitive, so the
responses are kept out of the contact transcript — the transcript is the only
place Connect Customer can be told to hold them back from.

### Routing a contact to an agent

Getting a contact to an agent takes two actions. `UpdateContactTargetQueue`
chooses the queue, and `TransferContactToQueue` actually places the contact in
it:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const queue: connect.CfnQueue;

const toQueue = new connectflows.TransferContactToQueue(this, 'ToQueue');
toQueue.next(end);

const hold = new connectflows.MessageParticipant(this, 'Hold', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Please hold for the next agent.')),
});
hold.next(toQueue);

const setQueue = new connectflows.UpdateContactTargetQueue(this, 'SetQueue', {
  targetQueue: connectflows.ContactTargetQueue.fromQueue(
    connectflows.QueueValue.fromQueue(queue),
  ),
});
setQueue.next(hold);
```

They are separate actions because choosing a queue and committing to it are
separate decisions — between the two you can announce the queue, check an
attribute, or branch on the estimated wait.

`ContactTargetQueue.fromAgent` targets a single agent's personal queue instead,
which is how you send a contact back to the agent who handled it last. It takes
an agent ARN or id; a queue ARN is rejected by the service even though the
parameter is a queue on the wire. Exactly one of the two is allowed, which the
factory methods make unrepresentable to get wrong.

A queue that is already full does not fail the contact — route
`ActionErrorType.QUEUE_AT_CAPACITY` somewhere that says so, or the participant
falls through to `next` with no explanation:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const callbackOffer: connectflows.MessageParticipant;

const toQueue = new connectflows.TransferContactToQueue(this, 'ToQueue');
toQueue.next(end);
toQueue.addErrorTransition(connectflows.ActionErrorType.QUEUE_AT_CAPACITY, callbackOffer);
```

Offering a callback is what that error transition is usually for — see
[Offering a callback instead of a wait](#offering-a-callback-instead-of-a-wait).

### Narrowing down which agents may take the contact

A queue offers a contact to any agent assigned to it. `UpdateContactRoutingCriteria`
narrows that down for a while, by asking for the agents who have a
[predefined attribute](https://docs.aws.amazon.com/connect/latest/adminguide/predefined-attributes.html)
at some level:

```ts
declare const toQueue: connectflows.TransferContactToQueue;

const preferFluent = new connectflows.UpdateContactRoutingCriteria(this, 'PreferFluent', {
  routingCriteria: connectflows.RoutingCriteria.fromSteps([
    {
      expression: connectflows.RoutingExpression.proficiencyAtLeast({
        name: 'Language',
        value: 'French',
        level: 4,
      }),
      expiry: connectflows.DurationValue.of(Duration.seconds(30)),
    },
    {
      expression: connectflows.RoutingExpression.proficiencyAtLeast({
        name: 'Language',
        value: 'French',
        level: 2,
      }),
      expiry: connectflows.DurationValue.of(Duration.minutes(1)),
    },
  ]),
});
preferFluent.next(toQueue);
```

The steps are tried in order and each holds the contact back only until its
`expiry` runs out, so the search widens on its own: fluent speakers for the first
30 seconds, anyone with some French for the next minute, and after that any agent
in the queue at all. A step with no `expiry` never gives way, so no later step is
ever reached — that is how you make a requirement absolute, at the cost of a
contact that may wait a long time.

`RoutingExpression.allOf` requires several attributes at once, and
`RoutingExpression.matchingAgents` asks for particular agents by id — which is how
you send a contact back to whoever dealt with it last:

```ts
declare const toQueue: connectflows.TransferContactToQueue;

const sameAgent = new connectflows.UpdateContactRoutingCriteria(this, 'SameAgent', {
  routingCriteria: connectflows.RoutingCriteria.fromSteps([
    {
      expression: connectflows.RoutingExpression.matchingAgents([
        connectflows.AgentValue.fromJsonPath('$.Attributes.lastAgent'),
      ]),
      expiry: connectflows.DurationValue.of(Duration.minutes(2)),
    },
  ]),
});
sameAgent.next(toQueue);
```

Set the criteria before the contact is queued, or from the customer queue flow
while it waits. Connect Customer supports the action in inbound, customer queue,
transfer to agent and transfer to queue flows only.

### Moving a waiting contact up its queue

`UpdateContactRoutingBehavior` changes where in the queue a waiting contact sits.
It only has an effect on a contact that is queued, so it belongs in a customer
queue flow, or immediately before the `TransferContactToQueue` that is about to
place the contact:

```ts
declare const end: connectflows.DisconnectParticipant;

const jumpQueue = new connectflows.UpdateContactRoutingBehavior(this, 'JumpQueue', {
  routingBehavior: connectflows.ContactRoutingBehavior.queuePriority(1),
});
jumpQueue.next(end);
```

Priority beats waiting time, so a contact at priority 1 is offered before one at
priority 5 that has waited longer. To nudge a contact along without overriding
the queue order outright, `ContactRoutingBehavior.adjustQueueTimeSeconds` makes
it look as though it had waited longer than it has — a negative adjustment moves
it back instead, and the real waiting time behind the metrics is untouched:

```ts
declare const end: connectflows.DisconnectParticipant;

const nudge = new connectflows.UpdateContactRoutingBehavior(this, 'Nudge', {
  routingBehavior: connectflows.ContactRoutingBehavior.adjustQueueTimeSeconds(120),
});
nudge.next(end);
```

Connect Customer accepts one of the two per action, which the factory methods make
unrepresentable to get wrong; chain two actions to do both. Neither can fail, so
unlike most actions these need no error transition at all.

`ContactRoutingBehavior.agentHierarchyProficiency` is the third option: it makes
the contact prefer the agents in one hierarchy group for a while, and falls back
to the whole queue once that expires. It can fail where the other two cannot,
because the group it names may not exist, so an action carrying one does get an
error transition.

### Moving a waiting contact to another queue

`DequeueContactAndTransferToQueue` takes a queued contact out of its queue and
puts it in another one. Because the contact is already waiting, this is not the
same as `UpdateContactTargetQueue` followed by `TransferContactToQueue` — those
two would queue it a second time:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const queue: connect.CfnQueue;

const overflow = new connectflows.DequeueContactAndTransferToQueue(this, 'Overflow', {
  targetQueue: connectflows.QueueReference.fromQueue(
    connectflows.QueueValue.fromString(queue.attrQueueArn),
  ),
});
overflow.next(end);
overflow.addErrorTransition(connectflows.ActionErrorType.QUEUE_AT_CAPACITY, end);
```

`targetQueue` is required here, unlike on the actions that only read a queue,
because moving a contact into the queue it is already waiting in would mean
nothing. The contact keeps its identity but starts a new segment, with the queued
one recorded as its previous contact. Connect Customer only supports the action in
a customer queue flow, and it fails for a contact that is already being joined to
an agent.

### Reading how busy the queue is

`CheckMetricData` branches on one real time metric, which is enough to decide
whether the queue is worth joining:

```ts
declare const toQueue: connectflows.TransferContactToQueue;
declare const callbackOffer: connectflows.MessageParticipant;
declare const queue: connect.CfnQueue;

const busy = new connectflows.CheckMetricData(this, 'CheckQueue', {
  metricType: connectflows.MetricType.OLDEST_CONTACT_IN_QUEUE_AGE_SECONDS,
  queue: connectflows.QueueReference.fromQueue(
    connectflows.QueueValue.fromString(queue.attrQueueArn),
  ),
});
busy.whenGreaterThan(300, callbackOffer);
busy.next(toQueue);
```

Leave `queue` out to read the queue the contact is currently targeting, which is
the usual case — then put the action after `UpdateContactTargetQueue`.
`QueueReference.fromAgent` reads one agent's personal queue instead; exactly one
of the two is allowed, which the factory methods make unrepresentable to get
wrong.

The three agent count metrics are more restricted than they look: Connect Customer
only supports `whenGreaterThan` on them — any value, but no other comparison — so
use `MetricType.NUMBER_OF_CONTACTS_IN_QUEUE` or
`MetricType.OLDEST_CONTACT_IN_QUEUE_AGE_SECONDS` when you need to compare some
other way — the service rejects the whole flow if another `when` method is used
on one of them.

`GetMetricData` instead fetches every metric at once and hands them to the rest of
the flow, which is how you tell the customer what the wait is rather than just
branching on it:

```ts
declare const end: connectflows.DisconnectParticipant;

const metrics = new connectflows.GetMetricData(this, 'Metrics', {
  channel: connectflows.QueueChannel.VOICE,
});

const announce = new connectflows.MessageParticipant(this, 'Announce', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString(
    'There are $.Metrics.Queue.Size callers ahead of you.',
  )),
});
announce.next(end);

metrics.next(announce);
```

Anywhere a `ParameterValue` is accepted, `ParameterValue.fromJsonPath` reads a
metric back by its JSONPath (the `GetMetricData` API docs list them all) —
which is how you branch on a metric `CheckMetricData` cannot check, such as the
estimated wait:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const callbackOffer: connectflows.MessageParticipant;

const longWait = new connectflows.Compare(this, 'LongWait', {
  comparisonValue: connectflows.ParameterValue.fromJsonPath('$.Metrics.Queue.EstimatedWaitTime'),
});
longWait.when(connectflows.Condition.numberGreaterThan(600), callbackOffer);
longWait.next(end);
```

Every metric is null until `GetMetricData` has run, and null again whenever the
contact centre has no activity to report — a null metric matches no numeric
condition, so give the branch that reads one somewhere sensible to fall through
to.

### Playing messages while the contact waits

`MessageParticipantIteratively` plays a series of messages over and over for as
long as the contact stays in the flow — the queue and hold loop. Only a customer
queue flow, a customer hold flow or an agent hold flow can run it; Connect Customer
rejects a contact flow that contains one.

On its own the loop never gives the flow back, so nothing after it is reachable.
`whenInterrupted` breaks out of it at a fixed interval, which is how a queue flow
plays music, checks the queue and comes back to the music:

```ts
declare const stopFlow: connectflows.EndFlowExecution;

const holdMusic = new connectflows.MessageParticipantIteratively(this, 'HoldMusic', {
  messages: [
    connectflows.IterativeMessage.text(
      connectflows.ParameterValue.fromString('Thanks for waiting, we will be with you shortly.'),
    ),
    connectflows.IterativeMessage.prompt(
      connectflows.PromptValue.fromString('a1b2c3d4-5678-90ab-cdef-EXAMPLE11111'),
    ),
  ],
});

const checkQueue = new connectflows.CheckMetricData(this, 'CheckQueue', {
  metricType: connectflows.MetricType.NUMBER_OF_AGENTS_AVAILABLE,
});
checkQueue.whenGreaterThan(0, stopFlow);
checkQueue.next(holdMusic);

holdMusic.whenInterrupted(connectflows.DurationValue.of(Duration.seconds(30)), checkQueue);
holdMusic.next(stopFlow);
```

Each message carries exactly one of a prompt, plain text, SSML or a media file,
so they are built with the `IterativeMessage` factory methods rather than given as
a struct with four optional properties. At least one message is required.

The interval and the branch are set in one call because Connect Customer rejects
either one on its own: an interval with nowhere to go, or a branch that nothing
ever takes. Unlike the other branching actions this one rejects
`ActionErrorType.NO_MATCHING_CONDITION` outright, and requires no errors to be
routed at all.

### Offering a callback instead of a wait

`CreateCallbackContact` creates a second contact that calls the customer back, so
they can hang up instead of waiting on hold. The number it calls is the contact's
callback number, which starts out as the number the customer called from —
`UpdateContactCallbackNumber` replaces it with one they key in:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const askAgain: connectflows.MessageParticipant;

const askForNumber = new connectflows.GetParticipantInput(this, 'AskForNumber', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Enter the number to call you back on.')),
  inputTimeLimit: connectflows.DurationValue.of(Duration.seconds(20)),
  storeInput: true,
  validation: connectflows.ParticipantInputValidation.internationalPhoneNumber(),
});

const setNumber = new connectflows.UpdateContactCallbackNumber(this, 'SetNumber', {
  callbackNumber: connectflows.ParameterValue.fromJsonPath('$.StoredCustomerInput'),
});
askForNumber.next(setNumber);
setNumber.addErrorTransition(connectflows.ActionErrorType.INVALID_CALLBACK_NUMBER, askAgain);
setNumber.addErrorTransition(connectflows.ActionErrorType.CALLBACK_NUMBER_NOT_DIALABLE, askAgain);

const callback = new connectflows.CreateCallbackContact(this, 'Callback', {
  initialCallDelay: connectflows.DurationValue.of(Duration.seconds(30)),
  maximumConnectionAttempts: 3,
  retryDelay: connectflows.DurationValue.of(Duration.minutes(5)),
});
setNumber.next(callback);

const confirm = new connectflows.MessageParticipant(this, 'Confirm', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('We will call you back shortly.')),
});
confirm.next(end);
callback.next(confirm);
```

`callbackNumber` must be a reference and nothing else — Connect Customer rejects a
literal there, since a callback number the flow already knows would not need
setting. `UpdateContactCallbackNumber` is the one action in this library that
cannot raise `NoMatchingError`: the service requires both
`INVALID_CALLBACK_NUMBER` and `CALLBACK_NUMBER_NOT_DIALABLE` to be routed and
rejects the flow if `NoMatchingError` is. Both fall through to the `next` action
when you do not handle them, but route them somewhere that asks again as above, or
a mistyped number becomes a callback that can never connect.

`initialCallDelay` is how long the callback waits before being routed, which is
what gives the customer time to hang up first. The callback then waits its turn in
the queue like any other contact, so creating it does not end the current contact:
say something and disconnect afterwards, as above.

The callback is placed from the outbound caller ID of the queue that routes it.
Pass `callerId` to override that — the number is required, and a name is only
shown if the customer's carrier displays one:

```ts
const callback = new connectflows.CreateCallbackContact(this, 'Callback', {
  initialCallDelay: connectflows.DurationValue.of(Duration.seconds(30)),
  maximumConnectionAttempts: 3,
  retryDelay: connectflows.DurationValue.of(Duration.minutes(5)),
  callerId: {
    number: connectflows.ParameterValue.fromString('+15145550100'),
    name: connectflows.ParameterValue.fromString('Example Support'),
  },
});
```

### Placing an outbound call

An outbound contact dials as soon as the flow reaches the first action that talks
to the participant. `CompleteOutboundCall` places the call explicitly, so the
actions before it — setting attributes, turning recording on, picking a caller ID
— run while the phone is still silent:

```ts
declare const end: connectflows.EndFlowExecution;

const dial = new connectflows.CompleteOutboundCall(this, 'Dial', {
  callerIdNumber: connectflows.ParameterValue.fromString('+15145550100'),
  connectionTimeLimit: connectflows.DurationValue.of(Duration.seconds(30)),
});
dial.next(end);
```

`callerIdNumber` must be a number claimed on the instance, and it is a number
only — Connect Customer rejects a `Name` on this action's caller ID outright, unlike
`CreateCallbackContact` and `TransferParticipantToThirdParty`. `connectionTimeLimit` is how long to let the destination ring; the
devguide documents 1 to 600 seconds, and Connect Customer only checks it when the
call is placed, so a value outside that range fails at run time rather than at
deploy time.

`CheckOutboundCallStatus` then branches on what picked up, which is the answering
machine detection result an outbound campaign produces:

```ts
declare const end: connectflows.EndFlowExecution;
declare const greet: connectflows.MessageParticipant;
declare const leaveMessage: connectflows.MessageParticipant;

const status = new connectflows.CheckOutboundCallStatus(this, 'CheckProgress');
status.whenCallAnswered(greet);
status.whenVoicemailBeep(leaveMessage);
status.whenVoicemailNoBeep(end);
status.whenNotDetected(end);
status.next(end);
```

All four branches have to be routed — Connect Customer rejects the action with any
other number of them, so route the results you do not care about at whatever you
gave `next` rather than leaving them out. The library fails the synthesis if one
is missing. Note also that a result with no matching branch raises
`ActionErrorType.NO_MATCHING_ERROR` here, not the `NO_MATCHING_CONDITION` the
other branching actions use.

### Texting the customer

`StartOutboundChatContact` sends an SMS. It creates a *new* contact with its own
flow and returns immediately, so the contact this flow is handling carries on:

```ts
declare const end: connectflows.EndFlowExecution;

const sms = new connectflows.StartOutboundChatContact(this, 'SendLink', {
  sourcePhoneNumber: connectflows.ParameterValue.fromString('arn:aws:connect:us-east-1:123456789012:phone-number/11111111-1111-1111-1111-111111111111'),
  destinationPhoneNumber: connectflows.ParameterValue.fromJsonPath('$.Attributes.customerNumber'),
  contactFlow: connectflows.ContactFlowValue.fromString('arn:aws:connect:us-east-1:123456789012:instance/22222222-2222-2222-2222-222222222222/contact-flow/33333333-3333-3333-3333-333333333333'),
  initialSystemMessage: connectflows.ParameterValue.fromString('Here is the link we discussed.'),
  relateToCurrentContact: true,
});
sms.next(end);
```

The source is the *ARN* of a number claimed on the instance and enabled for SMS;
the destination is the number itself, in E.164 form. `relateToCurrentContact`
records the contact being handled as the new contact's related contact, which is
what lets an agent or a report see that the message came out of this
conversation.

### Transferring straight to an agent

`TransferContactToAgent` hands a voice contact to the agent without queueing, and
ends the flow:

```ts
const toAgent = new connectflows.TransferContactToAgent(this, 'ToAgent');
```

It only works from a transfer to agent or transfer to queue flow — the flow that
runs when an agent transfers a contact, not the one that answers the customer —
and if the agent is already on another contact the customer is disconnected. To
route a contact to a particular agent from an ordinary flow, target their personal
queue with `ContactTargetQueue.fromAgent` and `TransferContactToQueue` instead.

### Calling someone outside Connect Customer

`TransferParticipantToThirdParty` dials an external number and joins it to the
voice contact — a supplier, an on-call engineer, an interpreter. By default the
flow keeps running once the number answers, so the contact and the third party
are on the call together and the flow can still play messages or disconnect a
leg:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const apologise: connectflows.MessageParticipant;

const callSupplier = new connectflows.TransferParticipantToThirdParty(this, 'CallSupplier', {
  phoneNumber: connectflows.ParameterValue.fromJsonPath('$.Attributes.supplierNumber'),
  connectionTimeLimit: connectflows.DurationValue.of(Duration.seconds(30)),
  dtmfDigits: connectflows.ParameterValue.fromString('1234#'),
  callerIdNumber: connectflows.ParameterValue.fromString('+15145550199'),
  callerIdName: connectflows.ParameterValue.fromString('Example Support'),
});
callSupplier.next(end);
callSupplier.addErrorTransition(connectflows.ActionErrorType.CALL_FAILED, apologise);
```

`connectionTimeLimit` is how long to let the far end ring, between 1 and 600
seconds. `dtmfDigits` are sent once it answers, which is how an extension or a
menu choice on the other side is dialled through; Connect Customer accepts only
`0`–`9`, `*` and `#`. `callerIdNumber` and `callerIdName` are what the far end
sees, and either one alone is enough — unlike `CreateCallbackContact`, this action
accepts a name with no number, which is why the two are separate props rather than
one struct. Set neither and the caller ID is left out altogether, which Amazon
Connect also accepts. The *number* has to be one the instance has claimed, and
Connect Customer checks that when the flow is created, so a number it does not hold
fails the deployment; the number being *called* is not checked until the call is
placed.

Setting `continueFlowExecution: false` makes it a blind transfer instead: Amazon
Connect hands the contact over and stops running the flow. That changes which
errors exist. While the flow continues, the service *requires* the `CallFailed`
and `ConnectionTimeLimitExceeded` branches to be routed and the library falls
them through to `next` for you; with `continueFlowExecution: false` the service
*rejects* both, so the library stops emitting them and `next` is only reached if
the transfer never happens.

Connect Customer does not document this action, and the library models it from the
service's own behaviour — see [Limits](#limits).

### Remembering data on the contact

`UpdateContactAttributes` writes attributes onto the contact, where later actions
in this flow — and the agent's workspace — can read them back:

```ts
declare const end: connectflows.DisconnectParticipant;

const remember = new connectflows.UpdateContactAttributes(this, 'Remember', {
  attributes: {
    tier: connectflows.ParameterValue.fromString('gold'),
    enteredNumber: connectflows.ParameterValue.fromJsonPath('$.StoredCustomerInput'),
  },
});
remember.next(end);
```

Read them anywhere a `ParameterValue` is accepted with
`ParameterValue.fromJsonPath('$.Attributes.tier')`. Set `targetContact` to
`ContactAttributesTarget.RELATED` to write to the related contact instead of this
one, which is how a callback or a transfer passes data to its counterpart.

### Setting the contact's own fields

Attributes are data you attach to the contact; `UpdateContactData` writes the
contact's built-in fields — the name and description the agent sees, the
conversation's language, your own customer id, and the references shown in the
agent's workspace:

```ts
declare const end: connectflows.DisconnectParticipant;

const label = new connectflows.UpdateContactData(this, 'LabelContact', {
  name: connectflows.ParameterValue.fromString('Billing question'),
  description: connectflows.ParameterValue.fromString('The customer disputes an invoice.'),
  customerId: connectflows.ParameterValue.fromJsonPath('$.Attributes.crmCustomerId'),
  references: {
    'Order page': {
      type: connectflows.ContactReferenceType.URL,
      value: connectflows.ParameterValue.fromJsonPath('$.Attributes.orderUrl'),
    },
  },
});
label.next(end);
```

A reference's `type` decides how the agent's workspace renders the value — a
`URL` becomes a link, an `ATTACHMENT` a downloadable file. Setting `references`
replaces the contact's references rather than adding to them, so passing an empty
collection clears them.

Every property is optional on its own, but Connect Customer rejects an action that
sets nothing at all, and `targetContact` does not count — it says which contact to
write to, not what to write. Set it to `ContactDataTarget.RELATED` to write to the
related contact instead of this one.

The same action carries the Voice ID configuration and the Amazon Q session; both
are covered below.

### Remembering data for this flow only

`UpdateFlowAttributes` is the flow's own scratch space. A flow attribute does not
follow the contact into another flow and is not shown to the agent, which makes it
the right place for working values the rest of the contact has no business seeing:

```ts
declare const end: connectflows.DisconnectParticipant;

const remember = new connectflows.UpdateFlowAttributes(this, 'Remember', {
  attributes: {
    attemptedMenu: connectflows.ParameterValue.fromString('main'),
  },
});
remember.next(end);
```

Read one back with `ParameterValue.fromJsonPath('$.FlowAttributes.attemptedMenu')`. Use
`UpdateContactAttributes` instead for data that has to outlive this flow.

### Tagging a contact

Tags are the contact's own metadata, separate from its attributes: they are what
contact search and cost allocation report on, not something the flow reads back.
`TagContact` sets them and `UntagContact` takes them off:

```ts
declare const end: connectflows.DisconnectParticipant;

const tag = new connectflows.TagContact(this, 'TagVip', {
  tags: {
    tier: connectflows.ParameterValue.fromString('gold'),
    campaign: connectflows.ParameterValue.fromJsonPath('$.Attributes.campaignId'),
  },
});

const untag = new connectflows.UntagContact(this, 'ForgetTier', {
  tagKeys: [connectflows.ParameterValue.fromString('tier')],
});

tag.next(untag);
untag.next(end);
```

Both take at least one entry, since Connect Customer rejects an empty collection.
Keys and values may both be resolved per contact: pass
`'$.Attributes.tierTagKey'` as a key to name the tag from an attribute. Only
user-defined tags can be written; the `aws:` prefixed system tags belong to AWS.
Setting a tag that already exists overwrites it, and each action applies either
all of its entries or none of them.

### Hiding the flow from the previous agent

`UpdatePreviousContactParticipantState` puts the participants the contact already
had on hold, so they cannot hear what the flow does next. That is the action to
reach for before a flow collects a card number from a customer the agent just
transferred:

```ts
declare const end: connectflows.DisconnectParticipant;

const holdAgent = new connectflows.UpdatePreviousContactParticipantState(this, 'HoldAgent', {
  participantState: connectflows.PreviousContactParticipantState.AGENT_ON_HOLD,
});
holdAgent.next(end);
```

Voice only, and only from an inbound contact flow or a transfer flow. Amazon
Connect rejects a value resolved per contact here, so `participantState` is a
plain enum with no escape hatch.

### Resuming a paused contact

A contact is paused through the API or by an agent — there is no `PauseContact`
action, so a flow can only ever resume one:

```ts
declare const end: connectflows.DisconnectParticipant;

const resume = new connectflows.ResumeContact(this, 'Resume');
resume.next(end);
```

This is what the `pauseContact` and `resumeContact` hooks on
`UpdateContactEventHooks` are for: those name the flow that *runs* when a contact
is paused, and this is the action that flow uses to start it again.

### Authenticating the caller by voice

Amazon Connect Voice ID takes three actions: `UpdateContactData` says what Voice
ID should do with this contact, `StartVoiceIdStream` sends it the call's audio, and
`CheckVoiceId` branches on what it made of the caller. Voice ID needs about ten
seconds of speech before it can decide, so start the stream as early as the flow
allows and leave the check until the caller has had a reason to talk:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const toAgent: connectflows.TransferContactToAgent;
declare const enrolWithAnAgent: connectflows.TransferContactToAgent;
declare const askSecurityQuestions: connectflows.GetParticipantInput;

const check = new connectflows.CheckVoiceId(this, 'CheckCaller', {
  option: connectflows.CheckVoiceIdOption.VOICE_AUTHENTICATION,
});
check.whenAuthenticated(toAgent);
check.whenNotAuthenticated(askSecurityQuestions);
check.whenInconclusive(askSecurityQuestions);
check.whenNotEnrolled(enrolWithAnAgent);
check.whenOptedOut(askSecurityQuestions);
check.next(end);

const greet = new connectflows.MessageParticipant(this, 'Greet', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Thanks for calling. How can I help?')),
});
greet.next(check);

const stream = new connectflows.StartVoiceIdStream(this, 'StartVoiceId');
stream.next(greet);

const turnOnVoiceId = new connectflows.UpdateContactData(this, 'TurnOnVoiceId', {
  voiceId: {
    streamAudio: true,
    authentication: {
      threshold: connectflows.ParameterValue.fromNumber(90),
      minimumSpeechTime: connectflows.DurationValue.of(Duration.seconds(10)),
    },
    fraudDetection: {
      threshold: connectflows.ParameterValue.fromNumber(80),
    },
  },
});
turnOnVoiceId.next(stream);
```

The three Voice ID features are independent, and leaving one out turns it off. What
Connect Customer will not accept is half of one: authentication needs both its
threshold and its minimum speech time, and fraud detection needs its threshold, so
each feature carries its settings rather than a bare switch. `{}` turns all three
off. A threshold accepts a reference, so it can vary per contact.

`option` chooses which of Voice ID's three results the action asks about, and each
one has its own branches — all of which must be routed:

| `CheckVoiceIdOption` | Branches, all required |
|---|---|
| `ENROLLMENT_STATUS` | `whenEnrolled`, `whenNotEnrolled`, `whenOptedOut` |
| `VOICE_AUTHENTICATION` | `whenAuthenticated`, `whenNotAuthenticated`, `whenInconclusive`, `whenNotEnrolled`, `whenOptedOut` |
| `FRAUD_DETECTION` | `whenHighRisk`, `whenLowRisk`, `whenInconclusive` |

Connect Customer requires the branches to be exactly the option's own set, so a
missing one, a repeated one, or one belonging to a different option is rejected —
send the results you do not care about wherever you sent `next`. Both actions are
voice only: on a chat or task contact they take `NO_MATCHING_ERROR`, which is also
where an unmatched result goes. Connect Customer rejects a `CheckVoiceId` that
routes `NO_MATCHING_CONDITION` at all.

### Recognising the customer

`GetCustomerProfile` looks the caller up in Amazon Connect Customer Profiles, and
`CreateCustomerProfile` opens a profile for the ones it does not find.
`ProfileSearch` says how to look: `byIdentifier` for a single profile key,
`byCriteria` for several combined with `AND` or `OR`:

```ts
declare const end: connectflows.DisconnectParticipant;

const recordPreference = new connectflows.UpdateCustomerProfile(this, 'RecordPreference', {
  profileData: {
    attributes: {
      preferredChannel: connectflows.ParameterValue.fromString('voice'),
    },
  },
});

const linkProfile = new connectflows.AssociateContactToCustomerProfile(this, 'LinkProfile', {
  profileId: connectflows.ParameterValue.fromJsonPath('$.Customer.ProfileId'),
  contactId: connectflows.ParameterValue.fromJsonPath('$.ContactId'),
});

const createProfile = new connectflows.CreateCustomerProfile(this, 'CreateProfile', {
  profileData: {
    firstName: connectflows.ParameterValue.fromJsonPath('$.Attributes.firstName'),
    phoneNumber: connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
  },
});

const findProfile = new connectflows.GetCustomerProfile(this, 'FindProfile', {
  search: connectflows.ProfileSearch.byIdentifier(
    connectflows.ParameterValue.fromString('_phone'),
    connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
  ),
  responseFields: [
    connectflows.CustomerProfileField.FIRST_NAME,
    connectflows.CustomerProfileField.attribute('preferredChannel'),
  ],
});

findProfile.next(recordPreference);
findProfile.addErrorTransition(connectflows.ActionErrorType.NONE_FOUND_ERROR, createProfile);
createProfile.next(linkProfile);
linkProfile.next(recordPreference);
recordPreference.next(end);
```

A field named in `responseFields` is read back with
`ParameterValue.fromJsonPath('$.Customer.FirstName')`, and `$.Customer.ProfileId` is
available once any of these actions has worked on a profile, whether it was asked
for or not.

The same profile fields are written through `profileData` and read through
`CustomerProfileField`, because Connect Customer takes a map on the way in and a
list of names on the way out. Custom attributes follow the same split:
`profileData.attributes` writes them, `CustomerProfileField.attribute()` reads
them. Both sides are checked against a closed set of names, so the constants
turn a typo into a synthesis failure instead of a deployment one; `of()` names a
field the library has no constant for yet.

`UpdateCustomerProfile` takes no profile id — it writes to the profile whichever
earlier action put in flow context. `AssociateContactToCustomerProfile` is for
the case Connect Customer cannot work out on its own: a customer the flow
identified some other way, or a profile it just created. It is also the only one
of the four that reads nothing back.

`GetCustomerProfile` has to match exactly one profile, so it comes with
`NONE_FOUND_ERROR` and `MULTIPLE_FOUND_ERROR` transitions. Mind the suffix: the
case actions above spell the same two errors `NONE_FOUND` and `MULTIPLE_FOUND`,
and Connect Customer rejects a flow that uses one family's spelling on the other's
action.

### Reading what the customer has bought

Once a profile is in flow context, `GetCustomerProfileObject` reads one object
belonging to it — an asset, an order, a case, or an object type mapping of your
own — and `GetCalculatedAttributesForCustomerProfile` reads the values Customer
Profiles works out from the customer's history:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const offerCallback: connectflows.CreateCallbackContact;

const lastOrder = new connectflows.GetCustomerProfileObject(this, 'LastOrder', {
  profileId: connectflows.ParameterValue.fromJsonPath('$.Customer.ProfileId'),
  objectType: connectflows.ParameterValue.fromString('_order'),
  search: connectflows.ProfileObjectSearch.latest(),
  responseFields: [
    connectflows.CustomerProfileObjectField.ORDER_STATUS,
    connectflows.CustomerProfileObjectField.orderAttribute('giftMessage'),
  ],
});

const readHistory = new connectflows.GetCalculatedAttributesForCustomerProfile(this, 'ReadHistory', {
  profileId: connectflows.ParameterValue.fromJsonPath('$.Customer.ProfileId'),
  calculatedAttributes: ['_average_hold_time', '_frequent_caller'],
});

const isFrequentCaller = new connectflows.Compare(this, 'IsFrequentCaller', {
  comparisonValue: connectflows.ParameterValue.fromJsonPath('$.Customer.CalculatedAttributes._frequent_caller'),
});
isFrequentCaller.when(connectflows.Condition.isEqualTo('true'), offerCallback);
isFrequentCaller.next(end);

lastOrder.next(readHistory);
readHistory.next(isFrequentCaller);
```

`ProfileObjectSearch` says which object of the type to read: `latest()` for the
most recent one, `byIdentifier()` for the one a search identifier points at.
Connect Customer wants one of the two and ignores a `UseLatest` of `false`
altogether, so the choice is a factory method rather than a boolean whose `false`
would silently do nothing. Fields named in `responseFields` are read back from
the customer namespace — `$.Customer.OrderStatus` — and the object's own id is
put there whether it was asked for or not, as `$.Customer.Order.OrderId`,
`$.Customer.Asset.AssetId` or `$.Customer.Case.CaseId`.

`calculatedAttributes` takes plain names, not constants, because a Customer
Profiles domain can define attributes of its own — there is no closed set to
check against. The library adds the `CalculatedAttributes.` prefix the flow
language wants, and the values come back under
`$.Customer.CalculatedAttributes.<name>`. At least one name is required, because
Connect Customer rejects an action that asks for none.

### Working a case

`GetCase`, `CreateCase` and `UpdateCase` reach into Amazon Connect Cases, so a
flow can pick up where the customer's last contact left off. `GetCase` searches by
field values, by customer, or both, and names in `responseFields` the fields to
make available to the rest of the flow:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const askWhichOne: connectflows.GetParticipantInput;

const openCase = new connectflows.CreateCase(this, 'OpenCase', {
  caseTemplateId: connectflows.ParameterValue.fromString('ae26b959-7a0e-40d7-8bb4-71f033761472'),
  linkContactToCase: true,
  caseFields: {
    title: connectflows.ParameterValue.fromString('Broken widget'),
    customer_id: connectflows.ParameterValue.fromJsonPath('$.Attributes.customerId'),
  },
});

const noteCall = new connectflows.UpdateCase(this, 'NoteCall', {
  caseId: connectflows.ParameterValue.fromJsonPath('$.Case.case_id'),
  linkContactToCase: false,
  caseFields: {
    last_contact_channel: connectflows.ParameterValue.fromString('VOICE'),
  },
});

const findCase = new connectflows.GetCase(this, 'FindCase', {
  linkContactToCase: true,
  searchFields: {
    order_id: connectflows.ParameterValue.fromJsonPath('$.Attributes.orderId'),
  },
  responseFields: ['title', 'status'],
});

findCase.next(noteCall);
findCase.addErrorTransition(connectflows.ActionErrorType.NONE_FOUND, openCase);
findCase.addErrorTransition(connectflows.ActionErrorType.MULTIPLE_FOUND, askWhichOne);
openCase.next(noteCall);
noteCall.next(end);
```

A field named in `responseFields` is read back with
`ParameterValue.fromJsonPath('$.Case.status')`, and `$.Case.case_id` is available once
any of the three has worked on a case — which is how `UpdateCase` above finds the
one `GetCase` just found. `UpdateCase` needs that reference — Connect Customer
rejects a static case id.

`linkContactToCase` is required on all three, because linking is what puts the
case on the contact in the agent's workspace and it can fail on its own. A linked
case therefore gets an `ActionErrorType.CONTACT_NOT_LINKED` transition, which
Connect Customer *rejects* on an unlinked one — the library follows the property, so
there is nothing to configure either way.

### Filing a task for later

`CreateTask` creates a separate contact that runs a task flow of its own. The flow
that files it carries straight on, so this is for the follow-up work a contact
leaves behind rather than for anything the customer is waiting on:

```ts
declare const end: connectflows.DisconnectParticipant;

const fileFollowUp = new connectflows.CreateTask(this, 'FileFollowUp', {
  name: connectflows.ParameterValue.fromString('Call the customer back'),
  contactFlow: connectflows.ContactFlowValue.fromString('arn:aws:connect:us-east-1:123456789012:instance/11111111-1111-1111-1111-111111111111/contact-flow/22222222-2222-2222-2222-222222222222'),
  description: connectflows.ParameterValue.fromString('The customer could not be helped on the call.'),
  attributes: {
    orderId: connectflows.ParameterValue.fromJsonPath('$.Attributes.orderId'),
  },
  references: {
    'Order page': {
      type: connectflows.TaskReferenceType.URL,
      value: connectflows.ParameterValue.fromString('https://example.com/orders/1234'),
    },
  },
  schedule: connectflows.TaskSchedule.afterDelay(connectflows.DurationValue.of(Duration.hours(4))),
});
fileFollowUp.next(end);
```

The attributes belong to the new task, not to the contact that filed it, so they
are how the task flow learns what the task is about. `references` is what the
agent sees alongside the task — a `TaskReferenceType.URL` becomes a link in their
workspace.

A task with no `schedule` is due immediately. `TaskSchedule.afterDelay` and
`TaskSchedule.at` are the two ways to put that off; Connect Customer rejects a task
that sets both, which is why they are factory methods on one property rather than
two properties.

### Giving the agent Amazon Q in Connect

`CreateWisdomSession` opens the session that puts recommendations and article
search in front of the agent for this contact, so it belongs before the contact is
handed to one:

```ts
declare const end: connectflows.DisconnectParticipant;

const startAssistant = new connectflows.CreateWisdomSession(this, 'StartAssistant', {
  assistant: connectflows.ParameterValue.fromString('arn:aws:wisdom:us-east-1:123456789012:assistant/11111111-1111-1111-1111-111111111111'),
});
startAssistant.next(end);
```

Voice contacts only — a chat contact reaching this action takes the error
transition. Amazon Q in Connect was called Amazon Connect Wisdom, which is why
both the action and the ARN still say wisdom.

### Ending a flow

`DisconnectParticipant` hangs up. `EndFlowExecution` stops the flow but leaves
the contact connected, which is what you want after handing the contact to a
queue — the flow has no more work to do, but the call is still live:

```ts
const stop = new connectflows.EndFlowExecution(this, 'Stop');

const toQueue = new connectflows.TransferContactToQueue(this, 'ToQueue');
toQueue.next(stop);
```

A flow module ends with `EndFlowModuleExecution`, which returns control to the
flow that invoked it. `DisconnectParticipant` inside a module ends the *contact*,
so the invoking flow never resumes. Connect Customer enforces the distinction: it
rejects a contact flow that contains an `EndFlowModuleExecution`.

### Handing the contact to another flow

`TransferToFlow` gives the rest of the contact to a different flow. Control does
not come back, so the actions after it run only if the transfer itself fails:

```ts
declare const couldNotTransfer: connectflows.MessageParticipant;
declare const salesFlow: connect.CfnContactFlow;

const transfer = new connectflows.TransferToFlow(this, 'ToSales', {
  contactFlow: connectflows.ContactFlowValue.fromContactFlow(salesFlow),
});
transfer.next(couldNotTransfer);
```

Whether the target flow can accept the contact depends on its type and on where
the contact is in its lifecycle, and Connect Customer only finds that out at run
time — a wrong target arrives as `NO_MATCHING_ERROR` on a live contact rather
than as a failed deployment, so give it somewhere to go.

### Running a flow when something happens to the contact

Some flows are not entered from the top but hung off an event — what the customer
hears while they wait, what the agent hears before they are joined, what happens
once one side hangs up. `UpdateContactEventHooks` points those events at flows:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const queueFlow: connect.CfnContactFlow;
declare const whisperFlow: connect.CfnContactFlow;

const setHooks = new connectflows.UpdateContactEventHooks(this, 'SetHooks', {
  hooks: [
    connectflows.ContactEventHook.customerQueue(
      connectflows.ContactFlowValue.fromContactFlow(queueFlow),
    ),
    connectflows.ContactEventHook.customerWhisper(
      connectflows.ContactFlowValue.fromContactFlow(whisperFlow),
    ),
  ],
});
setHooks.next(end);
```

The hooks outlive the flow that set them, so set them well before the event they
are for — a customer queue flow has to be in place before the contact is queued,
not after. Events left out keep whatever the contact already had, which is
usually what the queue itself is configured with, so this adds to and overrides
the contact's hooks rather than replacing the set. Setting the same event twice
in one action fails at synthesis time: an event runs one flow.

`ContactEventHook` covers all ten events Connect Customer supports, including
`customerRemaining` — the disconnect flow, which runs for whoever is still
connected after the other side leaves, and is where a post-call survey belongs.

### Reusing logic with a flow module

`InvokeFlowModule` runs a flow module and then carries on with this flow. Which
branch the module returned through decides where:

```ts
declare const proceed: connectflows.MessageParticipant;
declare const apology: connectflows.MessageParticipant;
declare const authModule: connect.CfnContactFlowModule;

const authenticate = new connectflows.InvokeFlowModule(this, 'Authenticate', {
  flowModule: connectflows.FlowModuleValue.fromFlowModule(authModule),
});
authenticate.whenSuccess(proceed);
authenticate.whenError(apology);
authenticate.next(apology);
```

`Success` and `Error` are the two branches every module built with
`FlowContent.forModule` exposes. A module's `Error` branch is the module
reporting a failure of its own — a normal return path, routed with `whenError` —
whereas `addErrorTransition` covers this action failing to run the module at all.

For a module whose document you wrote by hand, route its own declared branches by
name with `when('Authenticated', action)`. Get the name right: Connect Customer does
not check branch names against what the module declares, so a name matching
nothing deploys happily and is then simply never taken.

### Calling a Lambda function

`InvokeLambdaFunction` is how a flow reaches logic it does not contain — a lookup
in your own database, a decision too involved to express as conditions. The
function's response is read back through `ParameterValue.fromJsonPath('$.External.<key>')`:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const lookUp: lambda.Function;

const invoke = new connectflows.InvokeLambdaFunction(this, 'LookUpCaller', {
  lambdaFunction: connectflows.LambdaFunctionValue.fromFunction(lookUp),
  invocationTimeLimit: connectflows.DurationValue.of(Duration.seconds(3)),
  invocationAttributes: {
    callerNumber: connectflows.ParameterValue.fromJsonPath('$.CustomerEndpoint.Address'),
  },
});
invoke.next(end);

const branch = new connectflows.Compare(this, 'CheckTier', {
  comparisonValue: connectflows.ParameterValue.fromJsonPath('$.External.tier'),
});
```

`invocationTimeLimit` is required — Connect Customer has no default for it — and must
be between 1 and 8 seconds. The function has to be
associated with the Connect Customer instance — this library does not do that for
you, and a missing association shows up as `NO_MATCHING_ERROR` on a live contact
rather than as a failed deployment. Set `invocationType` to
`LambdaInvocationType.ASYNCHRONOUS` to fire the function and carry straight on
without a response, and `responseType` to `LambdaResponseType.JSON` for a function
that returns nested JSON rather than a flat map of strings.

### Pausing the flow

`Wait` pauses for up to `timeLimit`, which must be under 7 days. On its own it is
a timer. Adding an event branch makes it a wait *for something*, ending as soon as
either the event or the time limit arrives:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const resume: connectflows.MessageParticipant;

const pause = new connectflows.Wait(this, 'WaitForCustomer', {
  timeLimit: connectflows.DurationValue.of(Duration.minutes(5)),
});
pause.whenCustomerReturned(resume);
pause.whenWaitCompleted(end);
pause.next(end);
```

`whenCustomerReturned` waits for a customer who has stepped away from a chat, and
`whenBotParticipantDisconnected` for a bot to hand the contact back. One `Wait`
can only wait for one of the two, because the flow language carries a single
event; use a second `Wait` for the other. `whenWaitCompleted` is optional — it
separates "the timer ran out" from the fall-through that also catches anything
unhandled.

### Branching on hours of operation

`CheckHoursOfOperation` compares the current time against a set of hours:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const toQueue: connectflows.TransferContactToQueue;
declare const closed: connectflows.MessageParticipant;

const hours = new connectflows.CheckHoursOfOperation(this, 'CheckHours');
hours.whenWithinHours(toQueue);
hours.whenOutsideHours(closed);
hours.next(end);
```

With no `hoursOfOperation` it checks the hours of whichever queue the contact is
currently targeting, so it belongs after an `UpdateContactTargetQueue` — with no
target queue there are no hours to check and the action raises
`NO_MATCHING_ERROR`. Pass `hoursOfOperation` to check a specific set instead.

### Choosing the voice that speaks to the customer

`UpdateContactTextToSpeechVoice` sets the Amazon Polly voice used by every
message after it. Without one, Connect Customer speaks as `Joanna`:

```ts
declare const end: connectflows.DisconnectParticipant;

const voice = new connectflows.UpdateContactTextToSpeechVoice(this, 'SetVoice', {
  voice: connectflows.ParameterValue.fromString('Matthew'),
  engine: connectflows.TextToSpeechEngine.NEURAL,
  style: connectflows.TextToSpeechStyle.NEWSCASTER,
});
voice.next(end);
```

Not every voice supports every engine, and a style needs a neural voice that
offers it — an incompatible combination raises `NO_MATCHING_ERROR` rather than
failing to deploy, so check the [Amazon Polly voice
list](https://docs.aws.amazon.com/polly/latest/dg/available-voices.html) and route
that error yourself if the voice is not a literal you have verified. To pick
the voice per contact — from the customer's language, say — pass a dynamic
`voice`, and wrap the engine and style with
`TextToSpeechEngine.of(...)` / `TextToSpeechStyle.of(...)`:

```ts
declare const end: connectflows.DisconnectParticipant;

const voice = new connectflows.UpdateContactTextToSpeechVoice(this, 'SetVoice', {
  voice: connectflows.ParameterValue.fromJsonPath('$.External.voice'),
  engine: connectflows.TextToSpeechEngine.of(connectflows.ParameterValue.fromJsonPath('$.External.engine')),
});
voice.next(end);
```

### Turning flow logging on and off

`UpdateFlowLoggingBehavior` controls whether the rest of the contact is logged to
CloudWatch Logs. Flow logs record the parameters of each action, so bracket the
part of a flow that handles sensitive input:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const collectCardNumber: connectflows.GetParticipantInput;

const stopLogging = new connectflows.UpdateFlowLoggingBehavior(this, 'StopLogging', {
  loggingBehavior: connectflows.FlowLoggingBehavior.DISABLED,
});
stopLogging.next(collectCardNumber);

const resumeLogging = new connectflows.UpdateFlowLoggingBehavior(this, 'ResumeLogging', {
  loggingBehavior: connectflows.FlowLoggingBehavior.ENABLED,
});
resumeLogging.next(end);
```

The setting lasts for the rest of the contact, across a `TransferToFlow` as well,
so turn logging back on once past the sensitive section. It cannot be chosen at
contact time — Connect Customer rejects a dynamic value here, which is why
`loggingBehavior` is an enum rather than a `ParameterValue`.

### Recording and analysing the conversation

`UpdateContactRecordingBehavior` chooses who is recorded. Recording is off until
an action turns it on and then stays on, so the usual shape is to turn it on at
the start of the flow and off again around anything sensitive:

```ts
declare const collectCardNumber: connectflows.GetParticipantInput;

const stopRecording = new connectflows.UpdateContactRecordingBehavior(this, 'StopRecording');
stopRecording.next(collectCardNumber);
```

Naming no participant is what stops recording. Add Contact Lens analytics by
setting `analytics`, which needs both participants recorded — Contact Lens
analyses the conversation, not one side of it:

```ts
declare const end: connectflows.DisconnectParticipant;

const record = new connectflows.UpdateContactRecordingBehavior(this, 'Record', {
  recordAgent: true,
  recordCustomer: true,
  recordAgentScreen: true,
  analytics: {
    language: connectflows.ParameterValue.fromString('en-US'),
    voiceMode: connectflows.VoiceAnalyticsMode.POST_CONTACT,
    summaryModes: [connectflows.SummaryMode.POST_CONTACT],
    redaction: {
      results: connectflows.RedactionResults.REDACTED_ONLY,
      entities: [connectflows.RedactionEntity.CREDIT_DEBIT_NUMBER],
    },
  },
});
record.next(end);
```

`redaction` removes sensitive data from the stored transcript and recording once
the contact has ended. Leaving `entities` unset redacts every kind Contact Lens
can find, which is usually what you want; `RedactionResults.REDACTED_ONLY`
discards the original, and `REDACTED_AND_ORIGINAL` keeps both — anyone with
permission to the original still sees the card number.

`UpdateContactRecordingAndAnalyticsBehavior` is the newer action. It configures
exactly one of chat, voice or screen recording per action, so a flow that changes
more than one of them needs an action for each, but in exchange it reaches
settings the older action cannot — in particular in-flight redaction, which
redacts each chat message *before* the agent sees it:

```ts
declare const end: connectflows.DisconnectParticipant;

const analyseChat = new connectflows.UpdateContactRecordingAndAnalyticsBehavior(this, 'AnalyseChat', {
  behavior: connectflows.RecordingAndAnalyticsBehavior.chat({
    language: connectflows.ParameterValue.fromString('en-US'),
    inFlightRedaction: {
      maskMode: connectflows.RedactionMaskMode.ENTITY_TYPE,
      entities: [connectflows.RedactionEntity.CREDIT_DEBIT_NUMBER],
    },
  }),
});
analyseChat.next(end);
```

Eight entities cannot be redacted in flight, because recognising them needs more
of the conversation than the one message in hand; Connect Customer rejects a flow
that names one, so redact those from the stored transcript with `redaction`
instead. The
voice side of the same action takes the recording settings too, and screen
recording is a third behaviour that Connect Customer insists on having an action to
itself — chain it before or after:

```ts
declare const end: connectflows.DisconnectParticipant;

const analyseVoice = new connectflows.UpdateContactRecordingAndAnalyticsBehavior(this, 'AnalyseVoice', {
  behavior: connectflows.RecordingAndAnalyticsBehavior.voice({
    recordAgent: true,
    recordCustomer: true,
    analytics: {
      language: connectflows.ParameterValue.fromString('en-US'),
      mode: connectflows.VoiceAnalyticsMode.REAL_TIME,
    },
  }),
});
const recordScreen = new connectflows.UpdateContactRecordingAndAnalyticsBehavior(this, 'RecordScreen', {
  behavior: connectflows.RecordingAndAnalyticsBehavior.agentScreenRecording(),
});
analyseVoice.next(recordScreen);
recordScreen.next(end);
```

Connect Customer accepts one voice analytics mode per action, which is why `mode`
is singular; a flow that wants both real-time and post-contact analysis of the
same contact is not expressible.

Because it only ever configures one channel, Connect Customer requires
`ActionErrorType.CHANNEL_MISMATCH` to be routed — a contact on the other channel
has to go somewhere — and requires
`ActionErrorType.IN_FLIGHT_REDACTION_CONFIGURATION_FAILED` as well whenever the
action configures chat. Both fall through to `next` when you do not handle them,
which for in-flight redaction means the contact carries on with messages that may
not have been redacted; route it deliberately if that matters.

Neither action is supported in agent whisper, customer whisper or customer hold
flows.

### Streaming the customer's audio

`UpdateContactMediaStreamingBehavior` starts and stops sending the customer's
audio to a Kinesis video stream. Only the customer's audio can be streamed, so
the only choice is which direction:

```ts
declare const end: connectflows.DisconnectParticipant;

const stream = new connectflows.UpdateContactMediaStreamingBehavior(this, 'Stream', {
  streaming: connectflows.CustomerAudioStreaming.fromCustomer(),
});
stream.next(end);
```

`CustomerAudioStreaming.stopped()` stops streaming for the rest of the contact,
which is how a flow keeps a spoken card number out of the stream. The action is
voice only.

### Processing chat messages before they are delivered

`UpdateContactMediaProcessing` passes every chat message through a Lambda
function, which returns what the other participant receives — enough to
translate a conversation, mask something the agent should not see, or block
content outright:

```ts
declare const end: connectflows.DisconnectParticipant;

const translate = new connectflows.UpdateContactMediaProcessing(this, 'Translate', {
  chatProcessor: connectflows.ChatMessageProcessor.lambda({
    lambdaFunction: connectflows.LambdaFunctionValue.fromString('arn:aws:lambda:us-east-1:123456789012:function:Translate'),
    deliverUnprocessedMessages: true,
  }),
});
translate.next(end);
```

`deliverUnprocessedMessages` decides what happens when the function fails: off,
the message is dropped, which keeps unprocessed content away from the other
participant at the cost of silently losing part of the conversation; on, it is
delivered as written. `ChatMessageProcessor.none()` turns processing back off.
The action is chat only, and Connect Customer requires
`ActionErrorType.CHANNEL_MISMATCH` to be routed so a voice contact that reaches it
has somewhere to go.

### Handling errors

`addErrorTransition` routes the flow elsewhere when an action fails. Use
`ActionErrorType.NO_MATCHING_ERROR` to catch anything without a more specific
handler:

```ts
declare const end: connectflows.DisconnectParticipant;
declare const apology: connectflows.MessageParticipant;

const greeting = new connectflows.MessageParticipant(this, 'Greeting', {
  message: connectflows.Message.text(connectflows.ParameterValue.fromString('Thanks for calling.')),
});
greeting.next(end);
greeting.addErrorTransition(connectflows.ActionErrorType.NO_MATCHING_ERROR, apology);
```

Connect Customer requires some actions to route particular errors somewhere, and
rejects the whole flow when one is missing — a branching `GetParticipantInput`,
for example, must route `NO_MATCHING_ERROR`, `NO_MATCHING_CONDITION` and
`INPUT_TIME_LIMIT_EXCEEDED`. Any required error you do not route yourself falls
through to `next`, so a flow always deploys; `addErrorTransition` overrides that
wherever you want the failure handled somewhere other than the happy path.

## Using an action this library doesn't model yet

For an action type the library doesn't have a construct for yet, subclass
`NonTerminalAction` (or `TerminalAction`, for an action that ends the flow),
name the type with `ActionType.of`, and render its parameters. The action then
joins the flow like a built-in one:

```ts nofixture
import { Stack } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as connectflows from '@aws-cdk/aws-connect-flow-builder-alpha';

class SendFax extends connectflows.NonTerminalAction {
  constructor(scope: Construct, id: string) {
    super(scope, id, connectflows.ActionType.of('SendFax'));
  }

  public renderParameters(): object {
    return { FaxNumber: '+15555550100' };
  }
}

declare const stack: Stack;
declare const end: connectflows.DisconnectParticipant;

const fax = new SendFax(stack, 'Fax');
fax.next(end);
```

The name isn't checked against the action types Connect Customer supports, so an
unknown or feature-gated type fails at deployment.

## What this library checks

Connect Customer validates a flow when it is created, and it is the authority on
what a valid flow is. This library follows three rules about what it checks
before that:

- **Errors** for mistakes the service can't see, or that follow from what a
  parameter means and so can never become valid.
- **Warnings** you can acknowledge, for a current service limit the library
  knows about (the number of actions in a flow), and for an action no flow
  reaches, which would otherwise be left out of the content without notice.
- **Nothing** for everything else. Ranges, formats, combinations the service
  rejects and feature-gated parameters all reach Connect Customer and are
  rejected there, at deployment time. The service's rules change without a CDK
  release, so a copy of them here would drift.

Values that resolve later, such as JSONPath references and tokens, are never
checked.

Synthesis fails for:

- a builder call that would silently overwrite an earlier one: `next` twice on
  the same action, the same error handled twice, the same branch routed twice,
  two actions sharing an identifier;
- an action left half-built, where the missing piece is a transition rather than
  a value: a `Loop` with only one of its two branches, a `Compare` with no
  conditions, an action with no `next`;
- a JSONPath reference that does not start with `$.`, which would otherwise be
  rendered as literal text that Connect Customer accepts, giving a flow that
  deploys cleanly and reads the wrong value at runtime;
- a combined condition in a shape Connect Customer rejects, such as a mix of
  simple and combined conditions on one `Compare`, because which form is sent is
  decided by this library rather than by you;
- a reference whose unit isn't the one its time limit reads;
- a value that can't be right whatever the service does: percentages adding up
  to more than 100, a negative or fractional count, a DTMF key other than `0`-`9`,
  `*` and `#`, or a required collection (tags, attributes, messages, routing
  steps) passed empty.

Where the docs above describe a limit or a combination the service rejects, that
is documentation of the service's behaviour, not a promise that synthesis will
catch it for you.

## Limits

Connect Customer limits a flow to 250 actions, and rejects a larger one with an
empty error message. Synthesis warns about a flow over that limit, on its start
action; acknowledge the warning with
`Annotations.of(scope).acknowledgeWarning('@aws-cdk/aws-connect-flow-builder-alpha:tooManyActions')`
if the limit has been raised.

Through CloudFormation, a flow's content is limited to 256,000 characters. That
limit is part of the resource's schema, which CDK's template validation already
checks.

Splitting logic into flow modules is the usual way to stay under the limits.
