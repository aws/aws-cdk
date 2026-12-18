package cdk_rules.bedrock

import rego.v1

# Tier-conditional denied-topic definition length for AWS::Bedrock::Guardrail.
# The CloudFormation resource schema encodes Definition maxLength as 1000 (the
# STANDARD tier cap, already enforced by the engine's F3033 rule), so a denied
# topic definition between 201 and 1000 characters on the CLASSIC tier (explicitly
# set or assumed by default when TopicsTierConfig is omitted) passes schema
# validation and fails mid-deploy with a CloudFormation rollback.
#
# Because this runs on the synthesized template, it also covers L1 CfnGuardrail
# constructs, escape hatches, CfnInclude templates, and resolved token values.

# Effective CLASSIC tier (explicit CLASSIC or omitted TopicsTierConfig / TierName).
classic_topics_tier(topic_policy) := "CLASSIC" if {
	not topic_policy.TopicsTierConfig.TierName
}

classic_topics_tier(topic_policy) := tier if {
	tier := topic_policy.TopicsTierConfig.TierName
	is_string(tier)
	tier == "CLASSIC"
}

# Denied-topic Definition must not exceed 200 characters on CLASSIC tier
violation contains v if {
	some name in resources_of_type("AWS::Bedrock::Guardrail")
	topic_policy := resolve(name, "Properties.TopicPolicyConfig")
	is_object(topic_policy)
	tier := classic_topics_tier(topic_policy)
	topics := topic_policy.TopicsConfig
	is_array(topics)
	some i, topic in topics
	definition := topic.Definition
	is_string(definition)
	count(definition) > 200
	v := make_diag_at(
		"CDK-Bedrock-001", "ERROR", name,
		sprintf("Properties.TopicPolicyConfig.TopicsConfig.%d.Definition", [i]),
		sprintf(
			"Denied-topic Definition is %d characters long, which exceeds the 200-character limit for the %s guardrail topics tier; shorten the definition or set TopicsTierConfig.TierName to STANDARD (requires CrossRegionConfig) to allow up to 1000 characters",
			[count(definition), tier],
		),
	)
}
