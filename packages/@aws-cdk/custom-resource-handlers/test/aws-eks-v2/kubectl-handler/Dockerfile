# Should match the kubectl provider runtime (Runtime.determineLatestPythonRuntime in aws-cdk-lib/aws-eks-v2/lib/kubectl-provider.ts)
FROM public.ecr.aws/lambda/python:3.13

ADD . /opt/lambda
WORKDIR /opt/lambda

RUN python3 test_helm.py

ENTRYPOINT [ "/bin/bash" ]
