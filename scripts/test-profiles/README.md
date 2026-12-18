Test profiles
================

These are collected when tests are run with `CDK_COLLECT_TEST_PROFILE=1`.

They affect how test (files) are grouped into test set which are run in parallel. By
packing more faster tests together, and leaving slow tests by themselves, we arrive
at equally sized gropus which should finish faster.

The profiling can be collected every once in a while; it doesn't need to be perfectly
up-to-date for the system to work. It also doesn't matter what machine the samples
are collected on, as the groupings should end up the same regardless of machine
(except perhaps with a scaling factor).
