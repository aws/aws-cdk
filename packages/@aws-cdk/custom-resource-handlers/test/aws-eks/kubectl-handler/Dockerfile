# Should match the kubectl provider runtime (Runtime.PYTHON_LATEST in lib/custom-resources-framework/config.ts)
FROM public.ecr.aws/lambda/python:3.13

ADD . /opt/lambda
WORKDIR /opt/lambda

RUN python3 test_helm.py

ENTRYPOINT [ "/bin/bash" ]
