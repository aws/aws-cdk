// Tests disabled output locking on a STANDARD (two-pipeline) channel, across the three packaged
// output group types that the MediaLive user guide lists under "Applicable outputs" for pipeline
// locking: HLS (live mode), CMAF Ingest and MediaPackage V2.
//
// Output locking is channel-wide — `OutputLockingMode` and `OutputLockingSettings` live on
// GlobalConfiguration — so this asserts that the
// service retains DISABLED regardless of which of those groups the channel carries.
// `integ.medialive-channel-global-avail` covers the same setting on a single-pipeline channel.
import * as mediapackagev2 from '@aws-cdk/aws-mediapackagev2-alpha';
import { IntegTest, ExpectedResult } from '@aws-cdk/integ-tests-alpha';
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as medialive from '../lib';

const app = new cdk.App();
const stack = new cdk.Stack(app, 'aws-cdk-medialive-disabled-locking');

const role = new iam.Role(stack, 'MediaLiveRole', {
  assumedBy: new iam.ServicePrincipal('medialive.amazonaws.com'),
});

const outputBucket = new s3.Bucket(stack, 'OutputBucket', {
  removalPolicy: cdk.RemovalPolicy.DESTROY,
  autoDeleteObjects: true,
});

// --- MediaPackage V2 ---
const empGroup = new mediapackagev2.ChannelGroup(stack, 'EmpGroup', {
  channelGroupName: 'integ-disabled-locking-group',
});
const empChannel = new mediapackagev2.Channel(stack, 'EmpChannel', {
  channelGroup: empGroup,
  channelName: 'integ-disabled-locking-channel',
});
new mediapackagev2.OriginEndpoint(stack, 'EmpEndpoint', {
  channel: empChannel,
  originEndpointName: 'integ-disabled-locking-hls',
  segment: mediapackagev2.Segment.cmaf(),
  manifests: [mediapackagev2.Manifest.hls({ manifestName: 'index' })],
});
empChannel.grants.ingest(role);

// STANDARD channels need a STANDARD input — an SRT caller with one source per pipeline.
const input = new medialive.Input(stack, 'Input', {
  inputName: 'integ-disabled-locking-input',
  input: medialive.InputConfiguration.srtCaller([
    { srtListenerAddress: '203.0.113.100', srtListenerPort: 5000 },
    { srtListenerAddress: '203.0.113.101', srtListenerPort: 5000 },
  ]),
});

// MediaPackage V2 requires an explicit framerate on video encodes.
const video = medialive.EncodeConfiguration.video({
  name: 'h264-1080p',
  width: 1920,
  height: 1080,
  codec: medialive.VideoCodecSettings.h264({
    rateControl: medialive.H264RateControl.cbr({ bitrate: cdk.Bitrate.mbps(5) }),
    framerate: medialive.Framerate.FPS_29_97,
  }),
});
const audio = medialive.EncodeConfiguration.audio({ name: 'aac-stereo', codec: medialive.AudioCodecSettings.aac() });

const channel = new medialive.Channel(stack, 'Channel', {
  channelName: 'integ-disabled-locking',
  channelClass: medialive.ChannelClass.STANDARD,
  role,
  inputs: [{ input }],
  globalConfiguration: {
    outputLocking: medialive.OutputLocking.disabled(),
  },
  outputGroups: [
    medialive.OutputGroupConfiguration.hls({
      name: 'hls-to-s3',
      // STANDARD channel: one destination per pipeline.
      destinations: [
        medialive.OutputDestination.toBucket(outputBucket, 'live/pipeline0'),
        medialive.OutputDestination.toBucket(outputBucket, 'live/pipeline1'),
      ],
      segment: medialive.Segment.seconds(6),
      keepSegments: 10,
      outputs: [{ encodes: [video, audio], outputName: 'hls_output' }],
    }),
    medialive.OutputGroupConfiguration.cmafIngest({
      name: 'cmaf',
      // CMAF ingest URLs must end with '/'.
      destinations: [
        medialive.OutputDestination.url('https://ingest.example.com/v1/channel/pipeline-0/'),
        medialive.OutputDestination.url('https://ingest.example.com/v1/channel/pipeline-1/'),
      ],
      segment: medialive.Segment.seconds(6),
      // CMAF Ingest carries one track per output.
      outputs: [
        { outputName: 'cmaf_video', nameModifier: '_video', encode: video },
        { outputName: 'cmaf_audio', nameModifier: '_audio', encode: audio },
      ],
    }),
    medialive.OutputGroupConfiguration.mediaPackageV2({
      name: 'emp',
      channel: empChannel,
      outputs: [
        { encode: video, outputName: 'emp_video' },
        { encode: audio, outputName: 'emp_audio' },
      ],
    }),
  ],
});

const test = new IntegTest(app, 'cdk-integ-medialive-disabled-locking', {
  testCases: [stack],
});

test.assertions.awsApiCall('MediaLive', 'describeChannel', { ChannelId: channel.channelId },
  ['EncoderSettings.GlobalConfiguration.OutputLockingMode'])
  .assertAtPath('EncoderSettings.GlobalConfiguration.OutputLockingMode', ExpectedResult.stringLikeRegexp('DISABLED'));

app.synth();
