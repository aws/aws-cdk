import * as cdk from '../../core';
import { LogGroupSelection } from '../lib';

describe('LogGroupSelection', () => {
  test('fails for fromLogGroups with no log groups', () => {
    expect(() => LogGroupSelection.fromLogGroups([])).toThrow(/needs at least one log group/);
  });

  test('fails for fromNamePrefixes with no prefixes', () => {
    expect(() => LogGroupSelection.fromNamePrefixes([])).toThrow(/needs at least one prefix/);
  });

  test('fails for fromNamePrefixes with an empty prefix', () => {
    expect(() => LogGroupSelection.fromNamePrefixes(['/app/', ''])).toThrow(/got an empty prefix in \["\/app\/",""\]/);
  });

  test('fails for a tokenized prefix list', () => {
    const stack = new cdk.Stack();
    const list = new cdk.CfnParameter(stack, 'Prefixes', { type: 'CommaDelimitedList' }).valueAsList;

    expect(() => LogGroupSelection.fromNamePrefixes(list)).toThrow(/needs a list of prefixes known at synthesis time/);
  });

  test('accepts a tokenized prefix', () => {
    const stack = new cdk.Stack();
    const prefix = new cdk.CfnParameter(stack, 'Prefix').valueAsString;

    expect(() => LogGroupSelection.fromNamePrefixes([prefix])).not.toThrow();
  });
});
