import { ContainerImage } from 'aws-cdk-lib/aws-ecs';
import { App, Size, Stack } from 'aws-cdk-lib';
import * as integ from '@aws-cdk/integ-tests-alpha';
import * as batch from 'aws-cdk-lib/aws-batch';

const app = new App();
const stack = new Stack(app, 'BatchJobDefinitionConsumableResources');

const image = ContainerImage.fromRegistry('public.ecr.aws/amazonlinux/amazonlinux:latest');

const license = new batch.ConsumableResource(stack, 'License', {
  totalQuantity: 10,
});

const ecsJobDefinition = new batch.EcsJobDefinition(stack, 'EcsJobDefinition', {
  container: new batch.EcsFargateContainerDefinition(stack, 'FargateContainer', {
    image,
    cpu: 1,
    memory: Size.mebibytes(2048),
  }),
  consumableResources: [{ consumableResource: license, quantity: 1 }],
});

const eksJobDefinition = new batch.EksJobDefinition(stack, 'EksJobDefinition', {
  container: new batch.EksContainerDefinition(stack, 'EksContainer', {
    image,
    cpuLimit: 1,
    memoryLimit: Size.mebibytes(2048),
  }),
  consumableResources: [{ consumableResource: license, quantity: 2 }],
});

const multiNodeJobDefinition = new batch.MultiNodeJobDefinition(stack, 'MultiNodeJobDefinition', {
  containers: [{
    startNode: 0,
    endNode: 1,
    container: new batch.EcsEc2ContainerDefinition(stack, 'MultiNodeContainer', {
      image,
      cpu: 1,
      memory: Size.mebibytes(2048),
    }),
    consumableResources: [{ consumableResource: license, quantity: 3 }],
  }],
});

const test = new integ.IntegTest(app, 'BatchJobDefinitionConsumableResourcesTest', {
  testCases: [stack],
});

function expectedProperties(quantity: number) {
  return {
    consumableResourceProperties: {
      consumableResourceList: [{
        consumableResource: integ.Match.stringLikeRegexp(':consumable-resource/'),
        quantity,
      }],
    },
  };
}

test.assertions.awsApiCall('Batch', 'describeJobDefinitions', {
  jobDefinitions: [ecsJobDefinition.jobDefinitionArn],
}).expect(integ.ExpectedResult.objectLike({
  jobDefinitions: [expectedProperties(1)],
}));

test.assertions.awsApiCall('Batch', 'describeJobDefinitions', {
  jobDefinitions: [eksJobDefinition.jobDefinitionArn],
}).expect(integ.ExpectedResult.objectLike({
  jobDefinitions: [expectedProperties(2)],
}));

test.assertions.awsApiCall('Batch', 'describeJobDefinitions', {
  jobDefinitions: [multiNodeJobDefinition.jobDefinitionArn],
}).expect(integ.ExpectedResult.objectLike({
  jobDefinitions: [{
    nodeProperties: {
      nodeRangeProperties: [expectedProperties(3)],
    },
  }],
}));

app.synth();
