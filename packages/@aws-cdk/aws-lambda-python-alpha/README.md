# Amazon Lambda Python Library

<!--BEGIN STABILITY BANNER-->

---

![cdk-constructs: Experimental](https://img.shields.io/badge/cdk--constructs-experimental-important.svg?style=for-the-badge)

> The APIs of higher level constructs in this module are experimental and under active development.
> They are subject to non-backward compatible changes or removal in any future version. These are
> not subject to the [Semantic Versioning](https://semver.org/) model and breaking changes will be
> announced in the release notes. This means that while you may use them, you may need to update
> your source code when upgrading to a newer version of this package.

---

<!--END STABILITY BANNER-->

This library provides constructs for Python Lambda functions.

Docker is required by default. You can opt in to [local bundling](#local-bundling-docker-less) to use the module without Docker.

## Python Function

Define a `PythonFunction`:

```ts
new python.PythonFunction(this, 'MyFunction', {
  entry: '/path/to/my/function', // required
  runtime: Runtime.PYTHON_3_8, // required
  index: 'my_index.py', // optional, defaults to 'index.py'
  handler: 'my_exported_func', // optional, defaults to 'handler'
});
```

All other properties of `lambda.Function` are supported, see also the [AWS Lambda construct library](https://github.com/aws/aws-cdk/tree/main/packages/aws-cdk-lib/aws-lambda).

## Python Layer

You may create a python-based lambda layer with `PythonLayerVersion`. If `PythonLayerVersion` detects a `requirements.txt`
or `Pipfile` or `poetry.lock` with the associated `pyproject.toml` at the entry path, then `PythonLayerVersion` will include the dependencies inline with your code in the
layer.

Define a `PythonLayerVersion`:

```ts
new python.PythonLayerVersion(this, 'MyLayer', {
  entry: '/path/to/my/layer', // point this to your library's directory
})
```

A layer can also be used as a part of a `PythonFunction`:

```ts
new python.PythonFunction(this, 'MyFunction', {
  entry: '/path/to/my/function',
  runtime: Runtime.PYTHON_3_8,
  layers: [
    new python.PythonLayerVersion(this, 'MyLayer', {
      entry: '/path/to/my/layer', // point this to your library's directory
    }),
  ],
});
```

## Packaging

If `requirements.txt`, `Pipfile`, `uv.lock` or `poetry.lock` exists at the entry path, the construct installs all required modules in a [Lambda compatible Docker container](https://gallery.ecr.aws/sam/build-python3.13) by default according to the `runtime` and with the Docker platform based on the target architecture of the Lambda function.

Python bundles are only recreated and published when a file in a source directory has changed.
Therefore (and as a general best-practice), it is highly recommended to commit a lockfile with a
list of all transitive dependencies and their exact versions. This will ensure that when any dependency version is updated, the bundle asset is recreated and uploaded.

To that end, we recommend using [`pipenv`], [`uv`] or [`poetry`] which have lockfile support.

- [`pipenv`](https://pipenv-fork.readthedocs.io/en/latest/basics.html#example-pipfile-lock)
- [`poetry`](https://python-poetry.org/docs/basic-usage/#commit-your-poetrylock-file-to-version-control)
- [`uv`](https://docs.astral.sh/uv/concepts/projects/sync/#exporting-the-lockfile)

Packaging is executed using the `Packaging` class, which:

1. Infers the packaging type based on the files present.
2. If it sees a `Pipfile`, `uv.lock` or a `poetry.lock` file, it exports it to a compatible `requirements.txt` file with credentials (if they're available in the source files or in the bundling container).
3. Installs dependencies using `pip` or `uv`.
4. Copies the dependencies into an asset that is bundled for the Lambda package.

**Lambda with a requirements.txt**

```plaintext
.
├── lambda_function.py # exports a function named 'handler'
├── requirements.txt # has to be present at the entry path
```

**Lambda with a Pipfile**

```plaintext
.
├── lambda_function.py # exports a function named 'handler'
├── Pipfile # has to be present at the entry path
├── Pipfile.lock # your lock file
```

**Lambda with a poetry.lock**

```plaintext
.
├── lambda_function.py # exports a function named 'handler'
├── pyproject.toml # your poetry project definition
├── poetry.lock # your poetry lock file has to be present at the entry path
```

**Lambda with a uv.lock**

Reference: https://docs.astral.sh/uv/concepts/projects/layout/

```plaintext
.
├── lambda_function.py # exports a function named 'handler'
├── pyproject.toml # your poetry project definition
├── uv.lock # your uv lock file has to be present at the entry path
├── .python-version # this file is ignored, python version is configured via Runtime
```

**Excluding source files**

You can exclude files from being copied using the optional bundling string array parameter `assetExcludes`:

```ts
new python.PythonFunction(this, 'function', {
  entry: '/path/to/poetry-function',
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    // translates to `rsync --exclude='.venv'`
    assetExcludes: ['.venv'],
  },
});
```

**Including hashes**

You can include hashes in `poetry` using the optional boolean parameter `poetryIncludeHashes`:

```ts
new python.PythonFunction(this, 'function', {
  entry: '/path/to/poetry-function',
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    poetryIncludeHashes: true,
  },
});
```

**Excluding URLs**

You can exclude URLs in `poetry` using the optional boolean parameter `poetryWithoutUrls`:

```ts
new python.PythonFunction(this, 'function', {
  entry: '/path/to/poetry-function',
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    poetryWithoutUrls: true,
  },
});
```

## Local Bundling (Docker-less)

By default, dependencies are installed inside a Lambda-compatible Docker container. If Docker is unavailable or undesirable on the host, you can opt in to **local bundling**, which installs dependencies directly on your machine using the locally installed `pip`:

```ts
new python.PythonFunction(this, 'function', {
  entry: '/path/to/function',
  runtime: Runtime.PYTHON_3_12,
  bundling: {
    localBundling: {},
  },
});
```

Local bundling uses pip's `--platform`, `--python-version`, `--abi`, and `--only-binary=:all:` flags to select pre-built wheels for the target runtime and architecture. For example, you can bundle for `arm64` on an `x86_64` host.

Prerequisites on the host:

- `python3` (preferred) or `python` on `PATH`, with a pip version that supports your host Python. Use pip 20.3 or newer for repeated `--platform` flags and PEP 600 manylinux tags.
- If your project uses a lockfile-based dependency manager, the matching tool must also be on `PATH`:
  - `pipenv >= 2022.4.8` (for `pipenv requirements`)
  - `poetry >= 1.2` with `poetry export` available. Install `poetry-plugin-export` if it is missing. Poetry 2.0 and later do not include the plugin by default.
  - `uv >= 0.4` (for `uv export --frozen --no-emit-workspace --no-dev --no-editable`)
- Every dependency must publish a compatible wheel for the target platform. Source-only distributions are rejected (a source build would target the host OS/arch and not the Lambda runtime).
- On Windows hosts, local bundling supports plain `requirements.txt` projects. It rejects `pipenv`, `poetry` and `uv` projects at synthesis regardless of the shell. Use Docker bundling for lockfile-based projects on Windows.

Local bundling dereferences symlinks under `entry`, regardless of the asset's symlink-follow configuration. Every symlink left after applying `assetExcludes` must resolve inside `entry`. A link that resolves outside `entry` fails synthesis.

If local bundling fails for any reason, synthesis fails — there is no silent fallback to Docker.

Note that this is the inverse of `aws-lambda-nodejs`, where local bundling is the default and `forceDockerBundling` opts out. Python dependency resolution relies on the target platform publishing compatible wheels, which fails far more often than an `esbuild` run, so Docker stays the default here and local bundling is opt-in.

Local bundling rejects Docker-only options: `image`, `buildArgs`, `command`, `entrypoint`, `volumes`, `volumesFrom`, `user`, `securityOpt`, `network`, `workingDirectory`, `platform`, and `bundlingFileAccess`.

For private package indexes, configure pip on the host or set `environment` in your bundling options (for example, `environment: { PIP_INDEX_URL: indexUrl }`). These variables override the host environment for pip, lockfile exports, and hook commands. Poetry also uses the host's configured repository credentials. Local bundling removes the generated requirements file before packaging the asset.

Local hooks receive the original source directory as `inputDir` and the staged target as `outputDir`. The `beforeBundling` commands run in `inputDir` before the copy. Relative writes modify your source tree, and `assetExcludes` applies to generated files. The `afterBundling` commands run in `outputDir` after dependency installation.

CDK also calls both hook callbacks with `/asset-input` and `/asset-output` (including any output suffix) to generate command strings for the asset hash. CDK does not execute those commands locally. Hook callbacks should return command strings without reading or writing the paths they receive.

**Customizing platform tags**

If a dependency publishes a compatible wheel under an additional platform tag, include that tag in the list:

```ts
new python.PythonFunction(this, 'function', {
  entry: '/path/to/function',
  runtime: Runtime.PYTHON_3_12,
  bundling: {
    localBundling: {
      additionalPlatformTags: [python.PlatformTag.LINUX],
    },
  },
});
```

`additionalPlatformTags` appends tags after the defaults. Use `platformTags` to replace the defaults. If you set both, the extra tags follow your replacement list.

`PlatformTag.LINUX`, `PlatformTag.MANYLINUX2014`, and `PlatformTag.manylinuxGlibc2(28)` infer the architecture from the function or layer. The last example produces `manylinux_2_28_{arch}` for glibc 2.28. For an explicit tag, use `new python.PlatformTag('manylinux2010_x86_64')`. For `{arch}`, use `x86_64` for `Architecture.X86_64` and `aarch64` for `Architecture.ARM_64`. Only add a generic `linux_{arch}` tag after verifying that the wheel works on the target runtime.

The defaults list the runtime's versioned manylinux tags from newest to oldest and finish with `manylinux2014_{arch}`.

- Python 3.12 and above (Amazon Linux 2023) use `manylinux_2_34_{arch}` through `manylinux_2_17_{arch}`.
- Python 3.8 through 3.11 (Amazon Linux 2) use `manylinux_2_26_{arch}` through `manylinux_2_17_{arch}`.
- Python 3.6 and 3.7 (Amazon Linux) use `manylinux_2_17_{arch}`.

For `PythonLayerVersion`, local bundling targets the first entries of `compatibleRuntimes` and `compatibleArchitectures`. The defaults are Python 3.7 and `x86_64`. Set these properties to match the functions that use the layer so pip selects compatible wheels.

```ts
new python.PythonLayerVersion(this, 'MyLayer', {
  entry: '/path/to/my/layer',
  compatibleRuntimes: [Runtime.PYTHON_3_12],
  bundling: {
    localBundling: {},
  },
});
```

## Custom Bundling

For Docker bundling, customization can be performed by passing in additional build arguments that point to index URLs to private repos, or by using an entirely custom Docker images for bundling dependencies. The build args currently supported are:

- `PIP_INDEX_URL`
- `PIP_EXTRA_INDEX_URL`
- `HTTPS_PROXY`

Additional build args for bundling that refer to PyPI indexes can be specified as:

```ts
const entry = '/path/to/function';
const image = DockerImage.fromBuild(entry);

new python.PythonFunction(this, 'function', {
  entry,
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    buildArgs: { PIP_INDEX_URL: "https://your.index.url/simple/", PIP_EXTRA_INDEX_URL: "https://your.extra-index.url/simple/" },
  },
});
```

If using a custom Docker image for bundling, the dependencies are installed with `pip`, `pipenv` or `poetry` by using the `Packaging` class. A different bundling Docker image that is in the same directory as the function can be specified as:

 ```ts
const entry = '/path/to/function';
const image = DockerImage.fromBuild(entry);

new python.PythonFunction(this, 'function', {
  entry,
  runtime: Runtime.PYTHON_3_8,
  bundling: { image },
});
```

You can set additional Docker options to configure the build environment:

 ```ts
const entry = '/path/to/function';

new python.PythonFunction(this, 'function', {
  entry,
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    network: 'host',
    securityOpt: 'no-new-privileges',
    user: 'user:group',
    volumesFrom: ['777f7dc92da7'],
    volumes: [{ hostPath: '/host-path', containerPath: '/container-path' }],
  },
});
```

## Custom Bundling with Code Artifact

To use a Code Artifact PyPI repo, the `PIP_INDEX_URL` for bundling the function can be customized (requires AWS CLI in the build environment):

```ts
import { execSync } from 'child_process';

const entry = '/path/to/function';
const image = DockerImage.fromBuild(entry);

const domain = 'my-domain';
const domainOwner = '111122223333';
const repoName = 'my_repo';
const region = 'us-east-1';
const codeArtifactAuthToken = execSync(`aws codeartifact get-authorization-token --domain ${domain} --domain-owner ${domainOwner} --query authorizationToken --output text`).toString().trim();

const indexUrl = `https://aws:${codeArtifactAuthToken}@${domain}-${domainOwner}.d.codeartifact.${region}.amazonaws.com/pypi/${repoName}/simple/`;

new python.PythonFunction(this, 'function', {
  entry,
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    environment: { PIP_INDEX_URL: indexUrl },
  },
});
```

The index URL or the token are only used during bundling and thus not included in the final asset. Setting only environment variable for `PIP_INDEX_URL` or `PIP_EXTRA_INDEX_URL` should work for accessing private Python repositories with `pip`, `pipenv` and `poetry` based dependencies.

If you also want to use the Code Artifact repo for building the base Docker image for bundling, use `buildArgs`. However, note that setting custom build args for bundling will force the base bundling image to be rebuilt every time (i.e. skip the Docker cache). Build args can be customized as:

```ts
import { execSync } from 'child_process';

const entry = '/path/to/function';
const image = DockerImage.fromBuild(entry);

const domain = 'my-domain';
const domainOwner = '111122223333';
const repoName = 'my_repo';
const region = 'us-east-1';
const codeArtifactAuthToken = execSync(`aws codeartifact get-authorization-token --domain ${domain} --domain-owner ${domainOwner} --query authorizationToken --output text`).toString().trim();

const indexUrl = `https://aws:${codeArtifactAuthToken}@${domain}-${domainOwner}.d.codeartifact.${region}.amazonaws.com/pypi/${repoName}/simple/`;

new python.PythonFunction(this, 'function', {
  entry,
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    buildArgs: { PIP_INDEX_URL: indexUrl },
  },
});
```

## Command hooks

It is  possible to run additional commands by specifying the `commandHooks` prop:

```ts
const entry = '/path/to/function';
new python.PythonFunction(this, 'function', {
  entry,
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    commandHooks: {
      // run tests
      beforeBundling(inputDir: string): string[] {
        return ['pytest'];
      },
      afterBundling(inputDir: string): string[] {
        return ['pylint'];
      },
      // ...
    },
  },
});
```

The following hooks are available:

- `beforeBundling`: runs before copying the source files
- `afterBundling`: runs after all bundling commands

They all receive the directory containing the dependencies file (`inputDir`) and the
directory where the bundled asset will be output (`outputDir`). They must return
an array of commands to run. Commands are chained with `&&`. When inserting a path into a hook command, escape it for the shell that will execute the command.

The commands will run in the environment in which bundling occurs: inside the
container for Docker bundling or on the host OS for local bundling.

## Docker based bundling in complex Docker configurations

By default the input and output of Docker based bundling is handled via bind mounts.
In situations where this does not work, like Docker-in-Docker setups or when using a remote Docker socket, you can configure an alternative, but slower, variant that also works in these situations.

```ts
const entry = '/path/to/function';

new python.PythonFunction(this, 'function', {
  entry,
  runtime: Runtime.PYTHON_3_8,
  bundling: {
    bundlingFileAccess: BundlingFileAccess.VOLUME_COPY,
  },
});
```

## Troubleshooting

### Containerfile: no such file or directory

If you are on a Mac, using [Finch](https://github.com/runfinch/finch) instead of Docker, and see an error
like this:

```txt
lstat /private/var/folders/zx/d5wln9n10sn0tcj1v9798f1c0000gr/T/jsii-kernel-9VYgrO/node_modules/@aws-cdk/aws-lambda-python-alpha/lib/Containerfile: no such file or directory
```

That is a sign that your temporary directory has not been mapped into the Finch VM. Add the following to `~/.finch/finch.yaml`:

```yaml
additional_directories:
  - path: /private/var/folders/
  - path: /var/folders/
```

Then restart the Finch VM by running `finch vm stop && finch vm start`.
