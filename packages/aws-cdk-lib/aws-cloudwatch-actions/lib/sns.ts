import type { Construct } from 'constructs';
import * as cloudwatch from '../../aws-cloudwatch';
import * as iam from '../../aws-iam';
import * as sns from '../../aws-sns';
import * as cdk from '../../core';

/**
 * Use an SNS topic as an alarm action
 */
export class SnsAction implements cloudwatch.IAlarmAction {
  constructor(private readonly topic: sns.ITopic) {
  }

  /**
   * Returns an alarm action configuration to use an SNS topic as an alarm action
   */
  public bind(_scope: Construct, _alarm: cloudwatch.IAlarm): cloudwatch.AlarmActionConfig {
    return { alarmActionArn: this.topic.topicArn };
  }
}

/**
 * Use an SNS topic as a CloudWatch Omni alert notification target.
 *
 * Lets `cloudwatch.amazonaws.com` publish to the topic for the alerts of the alert's account and
 * Region, through the topic policy and, for a topic encrypted with a customer managed key, the key
 * policy. A referenced topic has no policy in the app, so its policy must allow this already; the
 * service does not check it and drops notifications it cannot publish.
 */
export class SnsAlertTarget implements cloudwatch.IAlertTarget {
  /**
   * @param topic the topic
   */
  constructor(private readonly topic: sns.ITopicRef) {
  }

  /**
   * Returns the notification target for the topic, and lets the alert's account publish to it.
   */
  public bind(_scope: Construct, alert: cloudwatch.IAlertRef): cloudwatch.AlertTargetConfig {
    const account = alert.env.account;
    const alertArns = cdk.Arn.format({
      service: 'cloudwatch',
      account,
      region: alert.env.region,
      resource: 'alert',
      resourceName: '*',
      arnFormat: cdk.ArnFormat.SLASH_RESOURCE_NAME,
    }, cdk.Stack.of(alert));
    sns.TopicGrants.fromTopic(this.topic).publish(new iam.ServicePrincipal('cloudwatch.amazonaws.com').withConditions({
      StringEquals: { 'aws:SourceAccount': account },
      ArnLike: { 'aws:SourceArn': alertArns },
    }));
    return { type: cloudwatch.AlertTargetType.SNS, arn: this.topic.topicRef.topicArn };
  }
}
