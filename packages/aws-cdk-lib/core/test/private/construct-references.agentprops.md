Construct Reference Properties
==============================

This file encodes a list of properties, that an agent will write tests for to try to falsify.
The actual list of tests is not fixed; instead, it is periodically refreshed, updated, trashed
and rewritten. Only the properties remain. In that sense it is similar to a traditional
property testing framework, except it's an agent with access to and knowledge of the code
base that produces the test cases, rather than a random number generator.

How to use this file
--------------------

Every property listed below has an identfier, and describes a statement that
should be true about the code.  Next to this file, there is a directory named
`construct-references.agentprops`, and for every property there is a file called
`construct-references.agentprops/<property-identifier>.test.ts`. Your job is to
make sure that file exists and contains a number of tests that do their
best to disprove the property. Use your knowledge of the code to write tests
that break the property. Keep the file up-to-date: if the tests in there
no longer accurately test the property (because either the property or the SUT
has changed), update them or delete them. If there are tests that test the same
thing, deduplicate them. If tests do not compile anymore, rewrite them. You can
do anything to the test file, provided that we end up in a situation with a
number of concrete, realistic tests that try to prove the property wrong.

IMPORTANT: If the property is unclearly or ambiguously stated, or lacks detail
in other ways, stop and present that problem to the user. Suggest some possible
interpretations and better wording for each.

IMPORTANT: You are not allowed to change the properties markdown file by
yourself! That always needs to happen either by a human, or with the explicit
approval of a human.

IMPORTANT: While the tests do their best to disprove the property, it may
be the case that the property is simply true and all tests pass. That is a
perfectly acceptable state to end up in as long as the tests cover both the
described property and the library code as well as possible.

The properties
--------------

(weak-the-same) A strong reference made weak using `Stack.consumeReference()`
behaves the same (throws an exception or produces the same template) as a weak
reference configured using `CrossStackReferences.of(...).produce()` or
`CrossStackReferences.of(...).consume()`, in all consumption scenarios.

(no-interference) A single CloudFormation reference (either `.ref` or
`.getAtt()` of some `CfnResource`) can render in different ways in the same
consuming stack if its reference strength is changed locally using either
`Stack.consumeReference()`, or `CrossStackReferences.of(consumingConstruct).consume()`.
Changing the strength of one consumption location does not affect the strength
of the other.

(closed-templates) For any app that synthesizes:
  - Inside a key where CloudFormation evaluates expressions (which for resources does
    include the `Metadata` block):
    - Every `Ref` and `Fn::GetAtt` resolves to an entity in the same template
    - Every `Fn::ImportValue` names an export declared by exactly one `Output` in the app.
    - Every `Fn::GetStackOutput` names an `Output` that exists in the stack it points at.
    - Every parameter a nested stack declares for a reference is supplied by its `AWS::CloudFormation::Stack` resource.
    - Every attributed retrieved from a Nested Stack is declared as an output inside it.
  - Every `DependsOn` names something defined in the same template.
Counterexample apps may not use `stack.resolve()` or deliberately construct
tokens that represent invalid CloudFormation intrinsics to fail this test.

(order-independent) The synthesized templates do not depend on the order in
which stacks, consumers or references are defined. The sampe type of error or
warning should be raised, though the specific constructs it is thrown on or
attached to may change. For lists in templates that represent sets, we do not
care about the order of elements in those lists. We also do not care about the
warnings that warn about cross-stack reference strength.