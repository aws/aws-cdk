#!/bin/bash
#---------------------------------------------------------------------------------------------------
# executes unit tests
#
# prepares a staging directory with the requirements
set -e
script_dir=$(cd $(dirname $0) && pwd)

# prepare staging directory
staging=$(mktemp -d)
trap "rm -rf ${staging}" EXIT
cd ${staging}

# copy src and overlay with test
cp -r ${script_dir}/../../../lib/aws-eks-v2/kubectl-handler/helm $PWD
cp ${script_dir}/test_helm.py $PWD
cp ${script_dir}/Dockerfile $PWD

EKS_HELM_TEST_NO_DOCKER=${EKS_HELM_TEST_NO_DOCKER:-""}
DOCKER_CMD=${CDK_DOCKER:-docker}

if [ -z ${EKS_HELM_TEST_NO_DOCKER} ]; then
  # this will run our tests inside the right environment
  $DOCKER_CMD build .
else
  python3 test_helm.py
fi
