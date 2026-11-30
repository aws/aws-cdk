Construct Reference Properties
==============================

This file encodes a list of properties, that an agent will write tests for to try to falsify.
The actual list of tests is not fixed; instead, it is periodically refreshed, updated, trashed
and rewritten. Only the properties remain. In that sense it is similar to a traditional
property testing framework, except it's an agent with access to and knowledge of the code
base that's the test generator, rather than a random number generator.

How to use this file
--------------------

Every property listed below has an identfier, and describes a statement that
should be true about the code.  Next to this file, there is a directory named
`construct-references.props`, and for every property there is a file called
`construct-references.props/<property-identifier>.test.ts`. Your job is to
make sure that file exists and contains a number of tests that do their
best to disprove the property. Use your knowledge of the code to write tests
that break the property. Keep the file up-to-date: if the tests in there
no longer accurately test the property, update them or delete them. If there
are tests that test the same thing, deduplicate them. If tests do not compile
anymore, rewrite them. You can do anything to the test file, provided that we
end up in a situation with a number of concrete, realistic tests that try to
prove the property wrong.

IMPORTANT: You are not allowed to change the properties markdown file by
yourself! That always needs to happen either by a human, or with the explicit
approval of a human.

IMPORTANT: While the tests do their best to disprove the property, it may
be the case that the property is simply true and all tests pass. That is not
a failure, it's a fine end state. But the tests do need to periodically be
re-evaluated against the property to make sure that the test is still
accurately representing the property, and the code hasn't changed in the mean
time to allow for new invalidation strategies.

The properties
---------------