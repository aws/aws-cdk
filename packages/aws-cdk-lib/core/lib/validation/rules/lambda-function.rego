package cdk_rules.lambda

import rego.v1

# Use literal layer ARNs from the final template. Intrinsic expressions can
# depend on deployment-time values, so comparing their text is unsafe.
layer_identity(arn) := concat(":", array.slice(parts, 0, 7)) if {
	is_string(arn)
	regex.match(`^arn:[^:]+:lambda:[^:]+:[0-9]{12}:layer:[A-Za-z0-9_-]+:[0-9]+$`, arn)
	parts := split(arn, ":")
}

violation contains v if {
	some name, resource in input.resources
	resource.resourceType == "AWS::Lambda::Function"
	layers := resource.properties.Layers
	is_array(layers)
	some i, first in layers
	some j, second in layers
	i < j
	first != second # Exact duplicates are covered by the engine's F3037 rule.
	identity := layer_identity(first)
	identity == layer_identity(second)
	v := make_diag_at(
		"CDK-Lambda-001", "ERROR", name,
		sprintf("Properties.Layers.%d", [j]),
		sprintf("Lambda function references multiple versions of the same layer: %v and %v. Specify only one version of each layer.", [first, second]),
	)
}
