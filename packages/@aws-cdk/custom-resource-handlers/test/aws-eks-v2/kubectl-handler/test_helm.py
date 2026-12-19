import logging
import os
import sys
import tempfile
import unittest
from unittest.mock import MagicMock, patch

try:
    # this is available only if executed with ./test.sh
    import helm
except ModuleNotFoundError as e:
    print(
        f"Unable to import helm ({e}). Use ./test.sh to run these tests. "
        + 'If you want to avoid running them in docker, run "EKS_HELM_TEST_NO_DOCKER=true ./test.sh"'
    )
    sys.exit(1)

VERSION = '1.0.0'


def helm_pull(repository):
    return ['helm', 'pull', repository, '--version', VERSION, '--untar']


def get_oci_cmd(repository, url_suffix='amazonaws.com', lambda_region='us-east-1'):
    with patch.dict(os.environ, {'AWS_REGION': lambda_region, 'AWS_URL_SUFFIX': url_suffix or ''}):
        if url_suffix is None:
            del os.environ['AWS_URL_SUFFIX']
        return helm.get_oci_cmd(repository, VERSION)


def private_ecr_login(host, region, repository):
    return {
        'ecr_login': ['aws', 'ecr', 'get-login-password', '--region', region],
        'helm_registry_login': ['helm', 'registry', 'login', '--username', 'AWS', '--password-stdin', host],
        'helm': helm_pull(repository),
    }


class GetOciCmdTest(unittest.TestCase):

    def test_private_ecr_login_for_registry_host_in_each_partition(self):
        cases = [
            # (url suffix, registry region)
            ('amazonaws.com', 'us-east-1'),
            ('amazonaws.com', 'eu-west-1'),
            ('amazonaws.com.cn', 'cn-northwest-1'),
            ('amazonaws.com', 'us-gov-east-1'),
            ('c2s.ic.gov', 'us-iso-east-1'),
            ('sc2s.sgov.gov', 'us-isob-east-1'),
            ('csp.hci.ic.gov', 'us-isof-south-1'),
            ('cloud.adc-e.uk', 'eu-isoe-west-1'),
            ('amazonaws.eu', 'eusc-de-east-1'),
        ]
        for url_suffix, region in cases:
            host = f'123456789012.dkr.ecr.{region}.{url_suffix}'
            repository = f'oci://{host}/charts/app'
            with self.subTest(repository=repository, url_suffix=url_suffix):
                self.assertEqual(get_oci_cmd(repository, url_suffix), private_ecr_login(host, region, repository))

    def test_private_ecr_login_for_repository_without_path(self):
        host = '123456789012.dkr.ecr.us-east-1.amazonaws.com'
        repository = f'oci://{host}'
        commands = get_oci_cmd(repository)
        self.assertEqual(commands['helm_registry_login'][-1], host)

    def test_private_ecr_login_for_region_of_another_partition_under_the_url_suffix(self):
        cases = [
            # (url suffix, registry region)
            ('amazonaws.com', 'us-gov-west-1'),
            ('amazonaws.com', 'cn-north-1'),
        ]
        for url_suffix, region in cases:
            host = f'123456789012.dkr.ecr.{region}.{url_suffix}'
            repository = f'oci://{host}/charts/app'
            with self.subTest(repository=repository, url_suffix=url_suffix):
                self.assertEqual(get_oci_cmd(repository, url_suffix), private_ecr_login(host, region, repository))

    def test_no_login_for_host_that_is_not_a_private_ecr_registry_host(self):
        repositories = [
            'oci://123456789012.dkr.ecr.us-east-1.example.com/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com.example.com/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com-example.com/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.example.amazonaws.com/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.example-amazonaws.com/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.amazonawsXcom/charts/app',
            'oci://123456789012.dkr.ecr.example.com.amazonaws.com/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.example.com./charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.example.COM/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.example.com.X/charts/app',
            'oci://123456789012.dkr.ecr.example.com/charts/app',
            'oci://123456789012.dkr.ecr.-x.amazonaws.com/charts/app',
            'oci://123456789012.dkr.ecr.amazonaws.com/charts/app',
            'oci://1.dkr.ecr.us-east-1.example.com/charts/app',
            'oci://1234.dkr.ecr.us-east-1.amazonaws.com/charts/app',
            # registry ID written in fullwidth digits
            'oci://\uff11\uff12\uff13\uff14\uff15\uff16\uff17\uff18\uff19\uff10\uff11\uff12.dkr.ecr.us-east-1.amazonaws.com/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.AMAZONAWS.COM/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com.cn/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com\n.example.com/charts/app',
            'oci://registry-1.docker.io/bitnamicharts/nginx',
        ]
        for repository in repositories:
            with self.subTest(repository=repository):
                self.assertEqual(get_oci_cmd(repository), {'helm': helm_pull(repository)})

    def test_no_login_for_registry_host_with_port_user_info_or_trailing_dot(self):
        repositories = [
            'oci://123456789012.dkr.ecr.us-east-1.example.com:443/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com:443/charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com./charts/app',
            'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com@example.com/charts/app',
            'oci://user@123456789012.dkr.ecr.us-east-1.amazonaws.com/charts/app',
            'oci://123456789012@example.com/charts/app',
        ]
        for repository in repositories:
            with self.subTest(repository=repository):
                self.assertEqual(get_oci_cmd(repository), {'helm': helm_pull(repository)})

    def test_no_login_for_registry_host_under_another_url_suffix(self):
        cases = [
            # (url suffix, repository)
            ('amazonaws.com', 'oci://123456789012.dkr.ecr.cn-north-1.amazonaws.com.cn/charts/app'),
            ('amazonaws.com', 'oci://123456789012.dkr.ecr.us-iso-east-1.c2s.ic.gov/charts/app'),
            ('amazonaws.com.cn', 'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com/charts/app'),
            ('amazonaws.com.cn', 'oci://123456789012.dkr.ecr.cn-north-1.amazonaws.comXcn/charts/app'),
            ('c2s.ic.gov', 'oci://123456789012.dkr.ecr.us-isob-east-1.sc2s.sgov.gov/charts/app'),
            ('c2s.ic.gov', 'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com/charts/app'),
        ]
        for url_suffix, repository in cases:
            with self.subTest(repository=repository, url_suffix=url_suffix):
                self.assertEqual(get_oci_cmd(repository, url_suffix), {'helm': helm_pull(repository)})

    def test_no_login_for_registry_host_without_url_suffix(self):
        repositories = [
            'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com/charts/app',
            # these hosts would match the registry pattern if an empty suffix were used
            'oci://123456789012.dkr.ecr.com./charts/app',
            'oci://123456789012.dkr.ecr.us-east-1./charts/app',
        ]
        for url_suffix in [None, '']:
            for repository in repositories:
                with self.subTest(repository=repository, url_suffix=url_suffix):
                    self.assertEqual(get_oci_cmd(repository, url_suffix), {'helm': helm_pull(repository)})

    def test_public_ecr_login_in_aws_partition(self):
        repository = 'oci://public.ecr.aws/charts/app'
        self.assertEqual(get_oci_cmd(repository, 'amazonaws.com', 'us-west-2'), {
            'ecr_login': ['aws', 'ecr-public', 'get-login-password', '--region', 'us-east-1'],
            'helm_registry_login': ['helm', 'registry', 'login', '--username', 'AWS', '--password-stdin', 'public.ecr.aws'],
            'helm': helm_pull(repository),
        })

    def test_no_public_ecr_login_outside_aws_partition(self):
        repository = 'oci://public.ecr.aws/charts/app'
        cases = [
            # (url suffix, lambda region)
            ('amazonaws.com.cn', 'cn-north-1'),
            ('amazonaws.com', 'us-gov-west-1'),
        ]
        for url_suffix, lambda_region in cases:
            with self.subTest(lambda_region=lambda_region):
                self.assertEqual(get_oci_cmd(repository, url_suffix, lambda_region), {'helm': helm_pull(repository)})

    def test_no_login_for_host_that_is_not_public_ecr(self):
        repository = 'oci://public.ecr.aws.example.com/charts/app'
        self.assertEqual(get_oci_cmd(repository), {'helm': helm_pull(repository)})

    def test_no_login_for_public_ecr_host_with_port_or_trailing_dot(self):
        repositories = [
            'oci://public.ecr.aws:443/charts/app',
            'oci://public.ecr.aws./charts/app',
        ]
        for repository in repositories:
            with self.subTest(repository=repository):
                self.assertEqual(get_oci_cmd(repository), {'helm': helm_pull(repository)})

    def test_logs_warning_when_url_suffix_is_missing(self):
        repository = 'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com/charts/app'
        for url_suffix in [None, '']:
            with self.subTest(url_suffix=url_suffix):
                with self.assertLogs(level=logging.WARNING) as logs:
                    get_oci_cmd(repository, url_suffix)
                warnings = [r for r in logs.records if r.levelno == logging.WARNING]
                self.assertEqual(len(warnings), 1, logs.output)
                self.assertIn('AWS_URL_SUFFIX', warnings[0].getMessage())

    def test_logs_url_suffix_when_host_is_not_a_private_ecr_registry_host(self):
        cases = [
            # (url suffix, repository)
            ('amazonaws.com', 'oci://registry-1.docker.io/bitnamicharts/nginx'),
            ('amazonaws.com', 'oci://public.ecr.aws/charts/app'),
            ('amazonaws.com.cn', 'oci://123456789012.dkr.ecr.us-east-1.amazonaws.com/charts/app'),
        ]
        for url_suffix, repository in cases:
            with self.subTest(repository=repository, url_suffix=url_suffix):
                with self.assertLogs(level=logging.INFO) as logs:
                    get_oci_cmd(repository, url_suffix)
                self.assertEqual(
                    [r.levelno for r in logs.records if url_suffix in r.getMessage()], [logging.INFO], logs.output)

    def test_logs_no_registry_host_mismatch_for_private_ecr_registry_host(self):
        url_suffix = 'amazonaws.com'
        repository = f'oci://123456789012.dkr.ecr.us-east-1.{url_suffix}/charts/app'
        with self.assertLogs(level=logging.INFO) as logs:
            get_oci_cmd(repository, url_suffix)
        self.assertEqual([r for r in logs.records if r.levelno >= logging.WARNING], [], logs.output)
        for message in logs.output:
            self.assertNotIn(url_suffix, message)

    def test_logs_no_user_info_from_repository(self):
        repository = 'oci://alice:secret-token@123456789012.dkr.ecr.us-east-1.amazonaws.com/charts/app'
        for url_suffix in ['amazonaws.com', None]:
            with self.subTest(url_suffix=url_suffix):
                with self.assertLogs(level=logging.DEBUG) as logs:
                    get_oci_cmd(repository, url_suffix)
                for message in logs.output:
                    self.assertNotIn('alice', message)
                    self.assertNotIn('secret-token', message)


class GetChartFromOciTest(unittest.TestCase):

    def setUp(self):
        self.tmpdir = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmpdir.cleanup)
        self.start_patch(patch.dict(os.environ, {'AWS_REGION': 'us-east-1', 'AWS_URL_SUFFIX': 'amazonaws.com'}))
        process = MagicMock(returncode=0)
        process.communicate.return_value = (b'', b'')
        self.popen = self.start_patch(patch('subprocess.Popen', return_value=process))
        self.check_output = self.start_patch(patch('subprocess.check_output', return_value=b''))

    def start_patch(self, patcher):
        mock = patcher.start()
        self.addCleanup(patcher.stop)
        return mock

    def test_logs_in_to_private_ecr_registry_host_before_pull(self):
        host = '123456789012.dkr.ecr.us-east-1.amazonaws.com'
        repository = f'oci://{host}/charts/app'

        chart_dir = helm.get_chart_from_oci(self.tmpdir.name, repository, VERSION)

        self.assertEqual([c.args[0] for c in self.popen.call_args_list], [
            ['aws', 'ecr', 'get-login-password', '--region', 'us-east-1'],
            ['helm', 'registry', 'login', '--username', 'AWS', '--password-stdin', host],
        ])
        self.assertEqual([c.args[0] for c in self.check_output.call_args_list], [helm_pull(repository)])
        self.assertEqual(chart_dir, os.path.join(self.tmpdir.name, 'app'))

    def test_pulls_without_login_from_other_registry_host(self):
        repository = 'oci://123456789012.dkr.ecr.us-east-1.example.com/charts/app'

        chart_dir = helm.get_chart_from_oci(self.tmpdir.name, repository, VERSION)

        self.assertEqual(self.popen.call_args_list, [])
        self.assertEqual([c.args[0] for c in self.check_output.call_args_list], [helm_pull(repository)])
        self.assertEqual(chart_dir, os.path.join(self.tmpdir.name, 'app'))


if __name__ == '__main__':
    unittest.main()


class CapTimeoutTest(unittest.TestCase):

    @staticmethod
    def context(remaining_seconds):
        context = MagicMock()
        context.get_remaining_time_in_millis.return_value = remaining_seconds * 1000
        return context

    def test_parse_duration_seconds(self):
        cases = [
            ('900s', 900),
            ('15m', 900),
            ('1h2m3s', 3723),
            ('1.5m', 90),
            ('500ms', 0.5),
        ]
        for duration, expected in cases:
            with self.subTest(duration=duration):
                self.assertEqual(helm.parse_duration_seconds(duration), expected)

    def test_parse_duration_seconds_returns_none_for_invalid_durations(self):
        for duration in ['', '900', 'abc', '15x', '15m foo', '-5m']:
            with self.subTest(duration=duration):
                self.assertIsNone(helm.parse_duration_seconds(duration))

    def test_caps_timeout_that_exceeds_remaining_lambda_time(self):
        self.assertEqual(helm.cap_timeout('900s', self.context(890)), '860s')
        self.assertEqual(helm.cap_timeout('15m', self.context(890)), '860s')

    def test_keeps_timeout_within_remaining_lambda_time(self):
        self.assertEqual(helm.cap_timeout('300s', self.context(890)), '300s')
        self.assertEqual(helm.cap_timeout('860s', self.context(890)), '860s')

    def test_keeps_timeout_when_it_cannot_be_capped(self):
        self.assertIsNone(helm.cap_timeout(None, self.context(890)))
        self.assertEqual(helm.cap_timeout('900s', None), '900s')
        self.assertEqual(helm.cap_timeout('not-a-duration', self.context(890)), 'not-a-duration')
        # no time left for helm at all: leave the timeout alone rather than passing a non-positive value
        self.assertEqual(helm.cap_timeout('900s', self.context(20)), '900s')

    def test_logs_warning_when_capping_timeout(self):
        with self.assertLogs(helm.logger, level='WARNING') as logs:
            helm.cap_timeout('900s', self.context(890))
        self.assertIn('capping it to 860s', logs.output[0])
