import { App, Duration, RemovalPolicy, Stack, Validations } from 'aws-cdk-lib';
import { BuildSpec, Cache, ComputeType, LinuxArmLambdaMicrovmBuildImage, Project } from 'aws-cdk-lib/aws-codebuild';
import { Bucket } from 'aws-cdk-lib/aws-s3';
import type { Construct } from 'constructs';
import { ExpectedResult, IntegTest } from '@aws-cdk/integ-tests-alpha';

class LinuxArmLambdaMicrovmImageTestStack extends Stack {
  public readonly project: Project;

  constructor(scope: Construct, id: string) {
    super(scope, id);

    // The bundled CloudFormation validator does not know the Lambda MicroVM environment and compute types yet.
    Validations.of(this).acknowledge({
      id: 'CloudFormation-Validate::W3030',
      reason: 'Lambda MicroVM values are not in the validator schema yet',
    });

    const cacheBucket = new Bucket(this, 'CacheBucket', {
      removalPolicy: RemovalPolicy.DESTROY,
    });

    this.project = new Project(this, 'MyProject', {
      buildSpec: BuildSpec.fromObject({
        version: '0.2',
        phases: {
          build: {
            commands: [
              'docker --version',
              'docker run --rm public.ecr.aws/docker/library/alpine:3 echo hello from a Lambda MicroVM build',
            ],
          },
        },
      }),
      // Lambda MicroVM compute supports build timeouts of up to 8 hours and S3 caches
      timeout: Duration.hours(2),
      cache: Cache.bucket(cacheBucket),
      environment: {
        computeType: ComputeType.MICROVM_BASE_2GB,
        buildImage: LinuxArmLambdaMicrovmBuildImage.AMAZON_LINUX_2023_NODE_26,
        // Lambda MicroVM compute supports Docker
        privileged: true,
      },
    });
  }
}

const app = new App();

const codebuildLinuxLambdaMicrovm = new LinuxArmLambdaMicrovmImageTestStack(app, 'codebuild-project-linux-arm-lambda-microvm');

const integ = new IntegTest(app, 'linux-arm-lambda-microvm-codebuild', {
  testCases: [codebuildLinuxLambdaMicrovm],
  // Lambda MicroVM compute (ARM_LAMBDA_MICROVM) is not available in all regions
  regions: ['us-east-1', 'us-east-2', 'us-west-2', 'ap-southeast-2', 'eu-central-1'],
});

// Confirm that the project was created with the Lambda MicroVM environment.
integ.assertions.awsApiCall('CodeBuild', 'batchGetProjects', {
  names: [codebuildLinuxLambdaMicrovm.project.projectName],
}).expect(ExpectedResult.objectLike({
  projects: [{
    environment: {
      type: 'ARM_LAMBDA_MICROVM',
      computeType: 'BUILD_MICROVM_BASE_2GB',
      privilegedMode: true,
    },
    timeoutInMinutes: 120,
  }],
}));

// Kick off a build
const startBuild = integ.assertions.awsApiCall('CodeBuild', 'startBuild', {
  projectName: codebuildLinuxLambdaMicrovm.project.projectName,
});

// Describe the build and wait for the status to be successful, which confirms that Docker works
integ.assertions.awsApiCall('CodeBuild', 'batchGetBuilds', {
  ids: [startBuild.getAttString('build.id')],
}).assertAtPath(
  'builds.0.buildStatus',
  ExpectedResult.stringLikeRegexp('SUCCEEDED'),
).waitForAssertions({
  totalTimeout: Duration.minutes(10),
  interval: Duration.seconds(30),
});

app.synth();
