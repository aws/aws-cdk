import { Construct } from 'constructs';
import * as ddb from '../../../aws-dynamodb';
import * as sfn from '../../../aws-stepfunctions';
import * as cdk from '../../../core';
import * as cxapi from '../../../cx-api';
import * as tasks from '../../lib';

/**
 * Renders an attribute value the way a DynamoPutItem task renders it, in a new app with the given context.
 */
function renderInTask(attribute: tasks.DynamoAttributeValue, context: { [key: string]: any } = {}) {
  const stack = new cdk.Stack(new cdk.App({ context }), 'Stack');
  const task = new tasks.DynamoPutItem(stack, 'PutItem', {
    table: ddb.Table.fromTableName(stack, 'Table', 'my-table'),
    item: { attribute },
  });
  return stack.resolve(task.toStateJson()).Parameters.Item.attribute;
}

describe('DynamoProjectionExpression', () => {
  test('should correctly configure projectionExpression', () => {
    expect(
      new tasks.DynamoProjectionExpression()
        .withAttribute('Messages')
        .atIndex(1)
        .atIndex(10)
        .withAttribute('Tags')
        .withAttribute('Items')
        .atIndex(0)
        .toString(),
    ).toEqual('Messages[1][10].Tags.Items[0]');
  });

  test('should throw if expression starts with atIndex', () => {
    expect(() => new tasks.DynamoProjectionExpression().atIndex(1).withAttribute('Messages').toString()).toThrow(
      /Expression must start with an attribute/,
    );
  });
});

describe('DynamoAttributeValue', () => {
  test('from string with a string literal', () => {
    // GIVEN
    const s = 'my-string';

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromString(s);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        S: s,
      },
    });
  });

  test('from string with a json path', () => {
    // GIVEN
    const s = '$.string';

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stringAt(s));

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        'S.$': s,
      },
    });
  });

  test('from number', () => {
    // GIVEN
    const n = 9;

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(n);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        N: `${n}`,
      },
    });
  });

  test('from number with a json path', () => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number'));

    // THEN
    expect(renderInTask(attribute)).toEqual({ 'N.$': "States.Format('{}', $.number)" });
  });

  test.each([
    [true, "States.Format('{}', $.number)"],
    [false, '$.number'],
  ])('from number with a json path and the feature flag set to %s', (flag, expected) => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number'));

    // THEN
    expect(renderInTask(attribute, { [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING]: flag })).toEqual({
      'N.$': expected,
    });
  });

  test('from number with a json path renders with the feature flag of each task', () => {
    // GIVEN
    const app = new cdk.App();
    const flagOff = new cdk.Stack(app, 'FlagOff');
    flagOff.node.setContext(cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING, false);
    const flagUnset = new cdk.Stack(app, 'FlagUnset');
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number'));

    // WHEN
    const flagOffTask = new tasks.DynamoPutItem(flagOff, 'PutItem', {
      table: ddb.Table.fromTableName(flagOff, 'Table', 'my-table'),
      item: { attribute },
    });
    const flagUnsetTask = new tasks.DynamoPutItem(flagUnset, 'PutItem', {
      table: ddb.Table.fromTableName(flagUnset, 'Table', 'my-table'),
      item: { attribute },
    });

    // THEN
    expect(flagOff.resolve(flagOffTask.toStateJson()).Parameters.Item.attribute).toEqual({ 'N.$': '$.number' });
    expect(flagUnset.resolve(flagUnsetTask.toStateJson()).Parameters.Item.attribute).toEqual({
      'N.$': "States.Format('{}', $.number)",
    });
  });

  test('from number with a json path keeps the path in toObject', () => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number'));
    const map = tasks.DynamoAttributeValue.fromMap({ number: attribute });

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute.toObject())).toEqual({ 'N.$': '$.number' });
    expect(sfn.FieldUtils.renderObject(map.toObject())).toEqual({ M: { number: { 'N.$': '$.number' } } });
    expect(sfn.FieldUtils.findReferencedPaths(attribute.toObject())).toEqual(['$.number']);
    expect(sfn.FieldUtils.containsTaskToken(tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$$.Task.Token')).toObject())).toBe(true);
  });

  test.each([
    [{}, "States.Format('{}', $.count)"],
    [{ [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING]: true }, "States.Format('{}', $.count)"],
    [{ [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING]: false }, '$.count'],
  ])('from map and from list with a json path number and the context %j', (context, expected) => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromMap({
      count: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.count')),
      counts: tasks.DynamoAttributeValue.fromList([
        tasks.DynamoAttributeValue.fromString('first'),
        tasks.DynamoAttributeValue.fromMap({
          count: tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.count')),
        }),
      ]),
      name: tasks.DynamoAttributeValue.fromString('name'),
    });

    // THEN
    expect(renderInTask(attribute, context)).toEqual({
      M: {
        count: { 'N.$': expected },
        counts: { L: [{ S: 'first' }, { M: { count: { 'N.$': expected } } }] },
        name: { S: 'name' },
      },
    });
  });

  test('from map with undefined from JavaScript returns { M: undefined }', () => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromMap(undefined as any);

    // THEN
    expect(attribute.toObject()).toStrictEqual({ M: undefined });
  });

  type AttributeMap = { [key: string]: tasks.DynamoAttributeValue };
  const pk = { pk: tasks.DynamoAttributeValue.fromString('pk') };
  describe.each<[string, string, (scope: Construct, table: ddb.ITable, values: AttributeMap) => sfn.TaskStateBase]>([
    ['DynamoPutItem item', 'Item', (scope, table, values) => new tasks.DynamoPutItem(scope, 'Task', { table, item: values })],
    ['DynamoPutItem expressionAttributeValues', 'ExpressionAttributeValues',
      (scope, table, values) => new tasks.DynamoPutItem(scope, 'Task', { table, item: pk, expressionAttributeValues: values })],
    ['DynamoGetItem key', 'Key', (scope, table, values) => new tasks.DynamoGetItem(scope, 'Task', { table, key: values })],
    ['DynamoUpdateItem key', 'Key', (scope, table, values) => new tasks.DynamoUpdateItem(scope, 'Task', { table, key: values })],
    ['DynamoUpdateItem expressionAttributeValues', 'ExpressionAttributeValues',
      (scope, table, values) => new tasks.DynamoUpdateItem(scope, 'Task', { table, key: pk, expressionAttributeValues: values })],
    ['DynamoDeleteItem key', 'Key', (scope, table, values) => new tasks.DynamoDeleteItem(scope, 'Task', { table, key: values })],
    ['DynamoDeleteItem expressionAttributeValues', 'ExpressionAttributeValues',
      (scope, table, values) => new tasks.DynamoDeleteItem(scope, 'Task', { table, key: pk, expressionAttributeValues: values })],
  ])('from number with a json path in %s', (_label, field, createTask) => {
    test('renders with the feature flag of a construct that holds only the task', () => {
      // GIVEN
      const app = new cdk.App({ context: { [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING]: true } });
      const stack = new cdk.Stack(app, 'Stack');
      const flagOff = new Construct(stack, 'FlagOff');
      flagOff.node.setContext(cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING, false);

      // WHEN
      const task = createTask(flagOff, ddb.Table.fromTableName(stack, 'Table', 'my-table'), {
        ':number': tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number')),
      });

      // THEN
      expect(stack.resolve(task.toStateJson()).Parameters[field][':number']).toEqual({ 'N.$': '$.number' });
    });

    test.each([
      [true, "States.Format('{}', $.number)"],
      [false, '$.number'],
    ])('renders with the feature flag of the task set to %s', (flag, expected) => {
      // GIVEN
      const app = new cdk.App({ context: { [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING]: flag } });
      const stack = new cdk.Stack(app, 'Stack');

      // WHEN
      const task = createTask(stack, ddb.Table.fromTableName(stack, 'Table', 'my-table'), {
        ':number': tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number')),
      });

      // THEN
      expect(stack.resolve(task.toStateJson()).Parameters[field][':number']).toEqual({ 'N.$': expected });
    });
  });

  test.each([
    '$',
    '$.x',
    '$.x0',
    '$.x1',
    '$.x9',
    '$.Az',
    '$.zZ',
    '$.ZA',
    '$$.State.RetryCount',
    '$.view_count',
    '$.items[0].count',
    '$.items[9].count',
    '$.items[10].count',
    '$.a[0][1].b',
    '$.a[2147483647].b',
    "$.detail['instance-id']",
    "$['view count']",
    "$['a,b']",
    "$['a b(c)']",
    "$['a.b']",
    "$['a@b']",
    "$['a$b']",
    "$['a*b']",
    "$['a?b']",
    "$['a:b']",
    "$['a\"b']",
    "$['1']",
    "$['\u00fc']",
  ])('from number with the json path %s', (path) => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt(path));

    // THEN
    expect(renderInTask(attribute)).toEqual({ 'N.$': `States.Format('{}', ${path})` });
  });

  test.each([
    '$.detail.instance-id',
    '$._count',
    '$.a.0',
    '$.\u00fcnit',
    '$.items[0]',
    '$.items[10]',
    '$.items[10][1]',
    '$.items[-1]',
    '$.items[01].count',
    '$.items[*]',
    '$..count',
    "$['a[0]']",
    "$['a[b']",
    "$['a]b']",
    "$['a{b}']",
    "$['a{b']",
    "$['a}b']",
    "$['a'b']",
    "$['a\\b']",
    "$['']",
    '$$',
    "$$['Execution']['Name']",
    'States.MathAdd($.count, 1)',
  ])('from number with the json path %s renders the path', (path) => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt(path));

    // THEN
    expect(renderInTask(attribute)).toEqual({ 'N.$': path });
  });

  test('from number with a number token that is not a json path', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const count = new cdk.CfnParameter(stack, 'Count', { type: 'Number' });

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(count.valueAsNumber);
    const task = new tasks.DynamoPutItem(stack, 'PutItem', {
      table: ddb.Table.fromTableName(stack, 'Table', 'my-table'),
      item: { attribute },
    });

    // THEN
    expect(stack.resolve(stack.toJsonString(sfn.FieldUtils.renderObject(attribute)))).toEqual({
      'Fn::Join': ['', ['{"attributeValue":{"N":"', { Ref: 'Count' }, '"}}']],
    });
    const state: any = task.toStateJson();
    expect(stack.resolve(stack.toJsonString(state.Parameters.Item))).toEqual({
      'Fn::Join': ['', ['{"attribute":{"N":"', { Ref: 'Count' }, '"}}']],
    });
  });

  test('number from string', () => {
    // GIVEN
    const n = '9';

    // WHEN
    const attribute = tasks.DynamoAttributeValue.numberFromString(n);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        N: n,
      },
    });
  });

  test('from binary', () => {
    // GIVEN
    const b = 'ejBtZ3d0ZmJicQ==';

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromBinary(b);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        B: b,
      },
    });
  });

  test('from string set', () => {
    // GIVEN
    const ss = ['apple', 'banana'];

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromStringSet(ss);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        SS: ss,
      },
    });
  });

  test('from number set', () => {
    // GIVEN
    const ns = [1, 2];

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumberSet(ns);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        NS: ['1', '2'],
      },
    });
  });

  test('number set from strings', () => {
    // GIVEN
    const ns = ['1', '2'];

    // WHEN
    const attribute = tasks.DynamoAttributeValue.numberSetFromStrings(ns);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        NS: ns,
      },
    });
  });

  test('from binary set', () => {
    // GIVEN
    const bs = ['Y2RrIGlzIGF3ZXNvbWU=', 'ejBtZ3d0ZmJicQ=='];

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromBinarySet(bs);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        BS: bs,
      },
    });
  });

  test('from map', () => {
    // GIVEN
    const m = { cdk: tasks.DynamoAttributeValue.fromString('is-cool') };

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromMap(m);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        M: {
          cdk: { S: 'is-cool' },
        },
      },
    });
  });

  test('map from JSONata expression', () => {
    // GIVEN
    const m = '{% $path %}';

    // WHEN
    const attribute = tasks.DynamoAttributeValue.mapFromJsonata(m);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        M: m,
      },
    });
  });

  test('map from invalid JSONata expression throws', () => {
    // GIVEN
    const m = 'invalid';

    // WHEN / THEN
    expect(() => {
      tasks.DynamoAttributeValue.mapFromJsonata(m);
    }).toThrow("Data JSONata expression values must either be exactly start with '{%' and end with '%}'");
  });

  test('map from json path', () => {
    // GIVEN
    const m = '$.path';

    // WHEN
    const attribute = tasks.DynamoAttributeValue.mapFromJsonPath(m);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        'M.$': m,
      },
    });
  });

  test('map from invalid json path throws', () => {
    // GIVEN
    const m = 'invalid';

    // WHEN / THEN
    expect(() => {
      tasks.DynamoAttributeValue.mapFromJsonPath(m);
    }).toThrow("Data JSON path values must either be exactly equal to '$' or start with '$.'");
  });

  test('from list', () => {
    // GIVEN
    const l = [tasks.DynamoAttributeValue.fromString('a string'), tasks.DynamoAttributeValue.fromNumber(7)];

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromList(l);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        L: [
          {
            S: 'a string',
          },
          {
            N: '7',
          },
        ],
      },
    });
  });

  test('from list with JSONata expression', () => {
    // GIVEN
    const m = '{% $list %}';
    // WHEN
    const attribute = tasks.DynamoAttributeValue.listFromJsonata(
      m,
    );

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        L: m,
      },
    });
  });

  test('from list with json path', () => {
    // GIVEN
    const m = '$.path';
    // WHEN
    const attribute = tasks.DynamoAttributeValue.listFromJsonPath(
      sfn.JsonPath.stringAt(m),
    );

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        'L.$': m,
      },
    });
  });

  test('from null', () => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNull(true);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        NULL: true,
      },
    });
  });

  test('from invalid boolean with JSONata expression', () => {
    // GIVEN
    const m = 'invalid';

    // WHEN / THEN
    expect(() => {
      tasks.DynamoAttributeValue.booleanFromJsonata(m);
    }).toThrow("Data JSONata expression values must either be exactly start with '{%' and end with '%}'");
  });

  test('from boolean with JSONata expression', () => {
    // GIVEN
    const m = '{% $bool %}';
    // WHEN
    const attribute = tasks.DynamoAttributeValue.booleanFromJsonata(m);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        BOOL: m,
      },
    });
  });

  test('from invalid boolean with json path', () => {
    // GIVEN
    const m = 'invalid';

    // WHEN / THEN
    expect(() => {
      tasks.DynamoAttributeValue.booleanFromJsonPath(m);
    }).toThrow("Data JSON path values must either be exactly equal to '$' or start with '$.'");
  });

  test('from boolean with json path', () => {
    // GIVEN
    const m = '$.path';
    // WHEN
    const attribute = tasks.DynamoAttributeValue.booleanFromJsonPath(sfn.JsonPath.stringAt(m));

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        'BOOL.$': m,
      },
    });
  });

  test('from boolean', () => {
    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromBoolean(true);

    // THEN
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        BOOL: true,
      },
    });
  });
});
