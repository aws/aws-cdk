import { Construct } from 'constructs';
import * as sfn from '../../../aws-stepfunctions';
import * as cdk from '../../../core';
import * as cxapi from '../../../cx-api';
import * as tasks from '../../lib';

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
    // GIVEN
    const stack = new cdk.Stack();
    const n = '$.number';

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt(n));

    // THEN
    expect(stack.resolve(sfn.FieldUtils.renderObject(attribute))).toEqual({
      attributeValue: {
        'N.$': "States.Format('{}', $.number)",
      },
    });
  });

  test.each([
    [true, "States.Format('{}', $.number)"],
    [false, '$.number'],
  ])('from number with a json path and the feature flag set to %s', (flag, expected) => {
    // GIVEN
    const app = new cdk.App({ context: { [cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING]: flag } });
    const stack = new cdk.Stack(app, 'Stack');

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number'));

    // THEN
    expect(stack.resolve(sfn.FieldUtils.renderObject(attribute))).toEqual({
      attributeValue: {
        'N.$': expected,
      },
    });
  });

  test('from number with a json path reads the feature flag of each stack that resolves it', () => {
    // GIVEN
    const app = new cdk.App();
    const flagOff = new cdk.Stack(app, 'FlagOff');
    flagOff.node.setContext(cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING, false);
    const flagUnset = new cdk.Stack(app, 'FlagUnset');

    // WHEN
    const rendered = sfn.FieldUtils.renderObject(tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number')));

    // THEN
    expect(flagOff.resolve(rendered)).toEqual({ attributeValue: { 'N.$': '$.number' } });
    expect(flagUnset.resolve(rendered)).toEqual({ attributeValue: { 'N.$': "States.Format('{}', $.number)" } });
  });

  test('from number with a json path reads the feature flag of the construct that resolves it', () => {
    // GIVEN
    const stack = new cdk.Stack(new cdk.App(), 'Stack');
    const flagOff = new Construct(stack, 'FlagOff');
    flagOff.node.setContext(cxapi.STEPFUNCTIONS_TASKS_DYNAMO_FROM_NUMBER_JSON_PATH_AS_STRING, false);

    // WHEN
    const rendered = sfn.FieldUtils.renderObject(tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt('$.number')));

    // THEN
    expect(stack.resolve(rendered, flagOff)).toEqual({ attributeValue: { 'N.$': '$.number' } });
    expect(stack.resolve(rendered)).toEqual({ attributeValue: { 'N.$': "States.Format('{}', $.number)" } });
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
    // GIVEN
    const stack = new cdk.Stack();

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(sfn.JsonPath.numberAt(path));

    // THEN
    expect(stack.resolve(sfn.FieldUtils.renderObject(attribute))).toEqual({
      attributeValue: {
        'N.$': `States.Format('{}', ${path})`,
      },
    });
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
    expect(sfn.FieldUtils.renderObject(attribute)).toEqual({
      attributeValue: {
        'N.$': path,
      },
    });
  });

  test('from number with a number token that is not a json path', () => {
    // GIVEN
    const stack = new cdk.Stack();
    const count = new cdk.CfnParameter(stack, 'Count', { type: 'Number' });

    // WHEN
    const attribute = tasks.DynamoAttributeValue.fromNumber(count.valueAsNumber);

    // THEN
    expect(stack.resolve(stack.toJsonString(sfn.FieldUtils.renderObject(attribute)))).toEqual({
      'Fn::Join': ['', ['{"attributeValue":{"N":"', { Ref: 'Count' }, '"}}']],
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
