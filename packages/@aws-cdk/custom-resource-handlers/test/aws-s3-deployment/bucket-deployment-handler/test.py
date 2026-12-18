# unit tests for the s3 bucket deployment lambda handler
import json
import logging
import os
import tempfile
import unittest
from unittest.mock import MagicMock, patch

import index
from botocore.exceptions import ClientError, WaiterError
from botocore.vendored import requests

# set TEST_AWSCLI_PATH to point to the "aws" stub we have here
scriptdir=os.path.dirname(os.path.realpath(__file__))
os.environ['TEST_AWSCLI_PATH'] = os.path.join(scriptdir, 'aws')

class TestHandler(unittest.TestCase):
    def setUp(self):
        self.logger = logging.getLogger()

        # clean up old aws.out file (from previous runs)
        try: os.remove("aws.out")
        except OSError: pass

    def test_invalid_request(self):
        resp = invoke_handler("Create", {}, expected_status="FAILED")
        self.assertEqual(resp["Reason"], "missing request resource property 'SourceBucketNames'. props: {}")

    def test_error_logger(self):
        with patch.object(self.logger, 'error') as error_logger_mock:
            invoke_handler("Create", {}, expected_status="FAILED")
            error_logger_mock.assert_called_once_with("| cfn_error: missing%20request%20resource%20property%20%27SourceBucketNames%27.%20props%3A%20%7B%7D")

    def test_error_logger_encoding_input(self):
        with patch.object(self.logger, 'error') as error_logger_mock:
            invoke_handler("Create", {
                "Test": "random%0D%0A%5BINFO%5D%20hacking"
            }, expected_status="FAILED")
            error_logger_mock.assert_called_once_with("| cfn_error: missing%20request%20resource%20property%20%27SourceBucketNames%27.%20props%3A%20%7B%27Test%27%3A%20%27random%250D%250A%255BINFO%255D%2520hacking%27%7D")

    def test_error_logger_crlf_injection(self):
        with patch.object(self.logger, 'error') as error_logger_mock:
            invoke_handler("Create", {
                "Test": "value\r\n[INFO] injected log line"
            }, expected_status="FAILED")
            call_args = error_logger_mock.call_args[0][0]
            self.assertNotIn('\r', call_args)
            self.assertNotIn('\n', call_args)

    
    def test_cloudfront_waiter_error_message(self):
        
        def mock_make_api_call(_self, operation_name, _kwarg):
            if operation_name == 'CreateInvalidation':
                return {'Invalidation': {'Id': '<invalidation-id>'}}
            if operation_name == 'GetInvalidation':
                raise WaiterError(
                    name='invalidation_completed',
                    reason='Max attempts exceeded',
                    last_response={'Invalidation': {'Status': 'InProgress'}}
                )
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Create", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "DistributionId": "<cf-dist-id>",
            }, expected_status="FAILED")

        self.assertIn("Unable to confirm that cache invalidation was successful", resp["Reason"])
        self.assertIn("CloudFront regression", resp["Reason"])

    def test_cloudfront_wait_for_invalidation(self):
        # CloudFormation passes custom resource properties as strings; direct invocations may pass booleans
        cases = [
            (None, True),
            (True, True),
            ('true', True),
            ('unrecognized', True),
            (False, False),
            ('false', False),
        ]
        for value, expect_wait in cases:
            with self.subTest(value=value):
                calls = []
                def mock_make_api_call(_self, operation_name, _kwarg):
                    calls.append(operation_name)
                    if operation_name == 'CreateInvalidation':
                        return {'Invalidation': {'Id': '<invalidation-id>'}}
                    if operation_name == 'GetInvalidation':
                        return {'Invalidation': {'Id': '<invalidation-id>', 'Status': 'Completed'}}
                    raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

                props = {
                    "SourceBucketNames": ["<source-bucket>"],
                    "SourceObjectKeys": ["<source-object-key>"],
                    "DestinationBucketName": "<dest-bucket-name>",
                    "DistributionId": "<cf-dist-id>",
                }
                if value is not None:
                    props["WaitForDistributionInvalidation"] = value

                with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
                    invoke_handler("Create", props)

                self.assertIn('CreateInvalidation', calls)
                self.assertEqual('GetInvalidation' in calls, expect_wait)

    def test_sanitize_message(self):
        sanitized = index.sanitize_message("twenty-one\r\n%0a%0aINFO:+User+logged+out%3dbadguy")

        # Expect the output sanitized string to remove newline characters and enforce double URL encoding
        self.assertEqual(sanitized, 'twenty-one%250a%250aINFO%3A%2BUser%2Blogged%2Bout%253dbadguy')

    def test_sanitize_message_non_string(self):
        sanitized = index.sanitize_message({"key": "value\r\ninjected"})
        # Non-string input should be converted to string and sanitized
        self.assertNotIn('\r', sanitized)
        self.assertNotIn('\n', sanitized)

    def test_sanitize_message_none(self):
        self.assertIsNone(index.sanitize_message(None))

    def test_aws_command_log_crlf_injection(self):
        # CRLF injected via aws_command arguments must be neutralized in the
        # "| aws ..." log line, verifying sanitization on a real logging path
        # (not just sanitize_message() in isolation).
        with patch.object(self.logger, 'info') as info_logger_mock, \
                patch('subprocess.check_call'):
            index.aws_command("s3", "cp", "s3://bucket/key\r\n[INFO] injected log line", "/tmp/dest")
            info_logger_mock.assert_called_once()
            logged = info_logger_mock.call_args[0][0]
            self.assertTrue(logged.startswith("| aws "))
            self.assertNotIn('\r', logged)
            self.assertNotIn('\n', logged)

    def test_create_update(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>"
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_create_no_delete(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Prune": "false"
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_update_no_delete(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Prune": "false"
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_create_exclude(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Exclude": ["sample.json"]
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "--exclude", "sample.json", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_update_exclude(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Exclude": ["sample.json"]
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "--exclude", "sample.json", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_create_include(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Include": ["/sample/*.json"]
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "--include", "/sample/*.json", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_update_include(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Include": ["/sample/*.json"]
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "--include", "/sample/*.json", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_create_include_exclude(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Exclude": ["/sample/*"],
            "Include": ["/sample/*.json"]
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "--exclude", "/sample/*", "--include", "/sample/*.json", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_update_include_exclude(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Exclude": ["/sample/*"],
            "Include": ["/sample/*.json"]
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "--exclude", "/sample/*", "--include", "/sample/*.json", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_create_no_extract_file(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Extract": "false"
        })

        self.assertAwsCommands(
                ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "/tmp/contents"],
                ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_update_no_extract_file(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Extract": "false"
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
                ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "/tmp/contents"],
                ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_create_multiple_include_exclude(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Exclude": ["/sample/*", "/another/*"],
            "Include": ["/sample/*.json", "/another/*.json"]
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "--exclude", "/sample/*", "--exclude", "/another/*", "--include", "/sample/*.json", "--include", "/another/*.json", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_update_multiple_include_exclude(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Exclude": ["/sample/*", "/another/*"],
            "Include": ["/sample/*.json", "/another/*.json"]
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "--exclude", "/sample/*", "--exclude", "/another/*", "--include", "/sample/*.json", "--include", "/another/*.json", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_create_update_multiple_sources(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket1>", "<source-bucket2>"],
            "SourceObjectKeys": ["<source-object-key1>", "<source-object-key2>"],
            "DestinationBucketName": "<dest-bucket-name>"
        })

        # Note: these are different files in real-life. For testing purposes, we hijack
        #       the command to output a static filename, archive.zip
        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket1>/<source-object-key1>", "archive.zip"],
            ["s3", "cp", "s3://<source-bucket2>/<source-object-key2>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_create_with_backslash_prefix_same_as_no_prefix(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "DestinationBucketKeyPrefix": "/"
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/"]
        )


    def test_create_update_with_dest_key(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "DestinationBucketKeyPrefix": "<dest-key-prefix>"
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/<dest-key-prefix>"]
        )

    def test_create_update_with_metadata(self):
        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "DestinationBucketKeyPrefix": "<dest-key-prefix>",
            "UserMetadata": { "best": "game" },
            "SystemMetadata": { "content-type": "text/html", "content-language": "en" }
        })

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/<dest-key-prefix>", "--content-type", "text/html", "--content-language", "en", "--metadata", "{\"best\":\"game\"}", "--metadata-directive", "REPLACE"]
        )

    def test_delete_no_retain(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'GetBucketTagging':
                assert kwarg['Bucket'] == '<dest-bucket-name>'
                return {'TagSet': [{'Key': 'random', 'Value': '<logical-resource-id>'}]}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)
        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            invoke_handler("Delete", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "RetainOnDelete": "false"
            }, physical_id="<physicalid>")

        self.assertAwsCommands(["s3", "rm", "s3://<dest-bucket-name>/", "--recursive"])

    # In a replace the logcal id of the custom resource will change
    # so the custom resource that gets the Delete event will no longer
    # "own" the bucket
    def test_replace_no_retain(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'GetBucketTagging':
                assert kwarg['Bucket'] == '<dest-bucket-name>'
                return {'TagSet': [{'Key': 'aws-cdk:cr-owned:-bucket>', 'Value': '<some-other-logical-id>'}]}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)
        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            invoke_handler("Delete", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "RetainOnDelete": "false"
            }, physical_id="<physicalid>")

        self.assertAwsCommands()

    def test_delete_with_dest_key(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'GetBucketTagging':
                assert kwarg['Bucket'] == '<dest-bucket-name>'
                return {'TagSet': [{'Key': 'random-key', 'Value': '<logical-resource-id>'}]}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)
        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            invoke_handler("Delete", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "DestinationBucketKeyPrefix": "<dest-key-prefix>",
                "RetainOnDelete": "false"
            }, physical_id="<physicalid>")

        self.assertAwsCommands(["s3", "rm", "s3://<dest-bucket-name>/<dest-key-prefix>", "--recursive"])

    def test_delete_with_retain_explicit(self):
        invoke_handler("Delete", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "RetainOnDelete": "true"
        }, physical_id="<physicalid>")

        # no aws commands (retain)
        self.assertAwsCommands()

    # RetainOnDelete=true is the default
    def test_delete_with_retain_implicit_default(self):
        invoke_handler("Delete", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>"
        }, physical_id="<physicalid>")

        # no aws commands (retain)
        self.assertAwsCommands()

    def test_delete_with_retain_explicitly_false(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'GetBucketTagging':
                assert kwarg['Bucket'] == '<dest-bucket-name>'
                return {'TagSet': [{'Key': 'random-key', 'Value': '<logical-resource-id>'}]}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)
        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            invoke_handler("Delete", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "RetainOnDelete": "false"
            }, physical_id="<physicalid>")

        self.assertAwsCommands(
            ["s3", "rm", "s3://<dest-bucket-name>/", "--recursive"]
        )

    #
    # update
    #

    def test_update_same_dest(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_update_same_dest_cf_invalidate(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'CreateInvalidation':
                assert kwarg['DistributionId'] == '<cf-dist-id>'
                assert kwarg['InvalidationBatch']['Paths']['Quantity'] == 1
                assert kwarg['InvalidationBatch']['Paths']['Items'][0] == '/*'
                return {'Invalidation': {'Id': '<invalidation-id>'}}
            if operation_name == 'GetInvalidation' and kwarg['Id'] == '<invalidation-id>':
                return {'Invalidation': {'Id': '<invalidation-id>', 'Status': 'Completed'}}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            invoke_handler("Update", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "DistributionId": "<cf-dist-id>"
            }, old_resource_props={
                "DestinationBucketName": "<dest-bucket-name>",
            }, physical_id="<physical-id>")

    def test_update_same_dest_cf_invalidate_custom_prefix(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'CreateInvalidation':
                assert kwarg['DistributionId'] == '<cf-dist-id>'
                assert kwarg['InvalidationBatch']['Paths']['Quantity'] == 1
                assert kwarg['InvalidationBatch']['Paths']['Items'][0] == '/<dest-prefix>/*'
                return {'Invalidation': {'Id': '<invalidation-id>'}}
            if operation_name == 'GetInvalidation' and kwarg['Id'] == '<invalidation-id>':
                return {'Invalidation': {'Id': '<invalidation-id>', 'Status': 'Completed'}}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            invoke_handler("Update", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "DestinationBucketKeyPrefix": "<dest-prefix>",
                "DistributionId": "<cf-dist-id>"
            }, old_resource_props={
                "DestinationBucketName": "<dest-bucket-name>",
            }, physical_id="<physical-id>")

    def test_update_same_dest_cf_invalidate_custom_paths(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'CreateInvalidation':
                assert kwarg['DistributionId'] == '<cf-dist-id>'
                assert kwarg['InvalidationBatch']['Paths']['Quantity'] == 2
                assert kwarg['InvalidationBatch']['Paths']['Items'][0] == '/path1/*'
                assert kwarg['InvalidationBatch']['Paths']['Items'][1] == '/path2/*'
                return {'Invalidation': {'Id': '<invalidation-id>'}}
            if operation_name == 'GetInvalidation' and kwarg['Id'] == '<invalidation-id>':
                return {'Invalidation': {'Id': '<invalidation-id>', 'Status': 'Completed'}}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            invoke_handler("Update", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "DistributionId": "<cf-dist-id>",
                "DistributionPaths": ["/path1/*", "/path2/*"]
            }, old_resource_props={
                "DestinationBucketName": "<dest-bucket-name>",
            }, physical_id="<physical-id>")

    def test_update_new_dest_retain(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
            "RetainOnDelete": "true"
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/"]
        )

    def test_update_new_dest_no_retain(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<new-dest-bucket-name>",
            "RetainOnDelete": "false"
        }, old_resource_props={
            "DestinationBucketName": "<old-dest-bucket-name>",
            "DestinationBucketKeyPrefix": "<old-dest-prefix>",
            "RetainOnDelete": "false"
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "rm", "s3://<old-dest-bucket-name>/<old-dest-prefix>", "--recursive"],
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<new-dest-bucket-name>/"]
        )

    def test_update_new_dest_retain_implicit(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<new-dest-bucket-name>",
        }, old_resource_props={
            "DestinationBucketName": "<old-dest-bucket-name>",
            "DestinationBucketKeyPrefix": "<old-dest-prefix>"
        }, physical_id="<physical-id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<new-dest-bucket-name>/"]
        )

    def test_update_new_dest_prefix_no_retain(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "DestinationBucketKeyPrefix": "<new-dest-prefix>",
            "RetainOnDelete": "false"
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
            "RetainOnDelete": "false"
        }, physical_id="<physical id>")

        self.assertAwsCommands(
            ["s3", "rm", "s3://<dest-bucket-name>/", "--recursive"],
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/<new-dest-prefix>"]
        )

    def test_update_new_dest_prefix_retain_implicit(self):
        invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "DestinationBucketKeyPrefix": "<new-dest-prefix>"
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id="<physical id>")

        self.assertAwsCommands(
            ["s3", "cp", "s3://<source-bucket>/<source-object-key>", "archive.zip"],
            ["s3", "sync", "--delete", "contents.zip", "s3://<dest-bucket-name>/<new-dest-prefix>"]
        )

    #
    # physical id
    #

    def test_physical_id_allocated_on_create_and_reused_afterwards(self):

        create_resp = invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
        })

        phid = create_resp['PhysicalResourceId']
        self.assertTrue(phid.startswith('aws.cdk.s3deployment'))

        # now issue an update and pass in the physical id. expect the same
        # one to be returned back
        update_resp = invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<new-dest-bucket-name>",
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, physical_id=phid)
        self.assertEqual(update_resp['PhysicalResourceId'], phid)

        # now issue a delete, and make sure this also applies
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'GetBucketTagging':
                return {'TagSet': [{'Key': 'aws-cdk:cr-owned:-bucket>', 'Value': '<logical-resource-id>'}]}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)
        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            delete_resp = invoke_handler("Delete", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "RetainOnDelete": "false"
            }, physical_id=phid)
        self.assertEqual(delete_resp['PhysicalResourceId'], phid)

    def test_fails_when_physical_id_not_present_in_update(self):
        update_resp = invoke_handler("Update", {
            "SourceBucketNames": ["<source-bucket>"],
            "SourceObjectKeys": ["<source-object-key>"],
            "DestinationBucketName": "<new-dest-bucket-name>",
        }, old_resource_props={
            "DestinationBucketName": "<dest-bucket-name>",
        }, expected_status="FAILED")

        self.assertEqual(update_resp['Reason'], "invalid request: request type is 'Update' but 'PhysicalResourceId' is not defined")

    def test_fails_when_physical_id_not_present_in_delete(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'GetBucketTagging':
                return {'TagSet': [{'Key': 'aws-cdk:cr-owned:-bucket>', 'Value': '<logical-resource-id>'}]}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            update_resp = invoke_handler("Delete", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<new-dest-bucket-name>",
            }, old_resource_props={
                "DestinationBucketName": "<dest-bucket-name>",
            }, expected_status="FAILED")

        self.assertEqual(update_resp['Reason'], "invalid request: request type is 'Delete' but 'PhysicalResourceId' is not defined")

    def test_physical_id_on_cloud_front_error(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'CreateInvalidation':
                raise ClientError({'Error': {'Code': '500', 'Message': 'Invalidation error'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Update", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "DistributionId": "<cf-dist-id>",
            }, old_resource_props={
                "DestinationBucketName": "<dest-bucket-name>",
            }, physical_id="<physical-id>", expected_status="FAILED")

        self.assertEqual(resp["PhysicalResourceId"], "<physical-id>")

    # no bucket tags removes content
    def test_no_tags_on_bucket(self):
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'GetBucketTagging':
                raise ClientError({'Error': {'Code': 'NoSuchTagSet', 'Message': 'The TagSet does not exist'}}, operation_name)
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            invoke_handler("Delete", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "RetainOnDelete": "false"
            }, physical_id="<physicalid>")

        self.assertAwsCommands(
            ["s3", "rm", "s3://<dest-bucket-name>/", "--recursive"]
        )
    
    def test_replace_markers(self):
        for json_aware_source_processing in [True, False]:
            with self.subTest(json_aware_source_processing=json_aware_source_processing):
                marker_config = {}
                if json_aware_source_processing:
                    marker_config = {"jsonEscape": "true"}
                index.extract_and_replace_markers("test.zip", "/tmp/out", {
                    "_marker3_": "value\"with\"quotes",
                    "_marker2_": "boom-marker2-replaced",
                    "_marker1_": "<<foo>>",
                }, marker_config)

                # assert that markers were replaced in the output
                with open("/tmp/out/subfolder/boom.txt", "r") as file:
                    self.assertEqual(file.read().rstrip(), "Another <<foo>> file with boom-marker2-replaced hey!\nLine 2 with <<foo>> again :-)")

                with open("/tmp/out/test.txt") as file:
                    self.assertEqual(file.read().rstrip(), "Hello, <<foo>> world")

                with open("/tmp/out/test.yaml") as file:
                    import yaml
                    content = file.read().rstrip()
                    yamlObject = yaml.safe_load(content) # valid yaml
                    if json_aware_source_processing:
                        self.assertEqual(content, "root:\n    key_with_quote: prefixvalue\\\"with\\\"quotessuffix\n    key_without_quote: prefixboom-marker2-replacedsuffix")
                    else:
                        self.assertEqual(content, "root:\n    key_with_quote: prefixvalue\"with\"quotessuffix\n    key_without_quote: prefixboom-marker2-replacedsuffix")

                with open("/tmp/out/test.json") as file:
                    content = file.read().rstrip()
                    if json_aware_source_processing:
                        # self.assertEqual(content, '{"root": {"key_with_quote": "prefixvalue\\"with\\"quotessuffix", "key_without_quote": "prefixboom-marker2-replacedsuffix"}}')
                        self.assertEqual(content, '{\n    "root": {\n        "key_with_quote": "prefixvalue\\"with\\"quotessuffix",\n        "key_without_quote": "prefixboom-marker2-replacedsuffix"\n    }\n}')
                        jsonObject = json.loads(content) # valid json
                    else:
                        self.assertEqual(content, '{\n    "root": {\n        "key_with_quote": "prefixvalue"with"quotessuffix",\n        "key_without_quote": "prefixboom-marker2-replacedsuffix"\n    }\n}')

    def test_marker_encodings(self):
        cases = [
            ('LITERAL', 'a"b', 'a"b'),
            ('UNQUOTED_JSON_VALUE', 'a"b\\c', 'a\\"b\\\\c'),
            ('UNQUOTED_JSON_VALUE', ['a"1', 'b'], '["a\\"1", "b"]'),
            ('JSON_VALUE', 'a"b', '"a\\"b"'),
            ('JSON_VALUE', ['a', 'b'], '["a", "b"]'),
            ('JSON_VALUE', {'k': 'v'}, '{"k": "v"}'),
        ]
        for encoding, value, expected in cases:
            with self.subTest(encoding=encoding, value=value):
                self.assertEqual(index.encode_marker_value('m', value, {'markerEncodings': {'m': encoding}}), expected)

    def test_yaml_string_encoding_keeps_values_strings(self):
        import yaml
        # Each value must come back as the same string from a YAML parser, whatever it looks like
        values = ['plain', 'arn:aws:s3:::bucket', 'a b', '', 'test"with"quotes', 'line\nbreak',
                  'true', 'True', 'NULL', 'yes', 'Off', 'y', 'n', '~', '.inf', '.NaN', '0x1F', '0o17',
                  '42', '1.5', '012345678901', '2024-01-01', '-', '#comment', 'a: b']
        for value in values:
            with self.subTest(value=value):
                rendered = index.encode_marker_value('m', value, {'markerEncodings': {'m': 'YAML_STRING'}})
                self.assertEqual(yaml.safe_load('v: ' + rendered)['v'], value)

        # A value that is unambiguous stays unquoted
        self.assertEqual(index.encode_marker_value('m', 'plain', {'markerEncodings': {'m': 'YAML_STRING'}}), 'plain')

    def test_default_marker_encoding_follows_json_escape(self):
        # Templates synthesized before per-marker encodings only carry `jsonEscape`, and must render as before
        self.assertEqual(index.encode_marker_value('m', 'a"b', {}), 'a"b')
        self.assertEqual(index.encode_marker_value('m', 'a"b', {'jsonEscape': 'true'}), 'a\\"b')
        self.assertEqual(index.encode_marker_value('m', ['a'], {'jsonEscape': 'true'}), '["a"]')

    def test_marker_encoding_overrides_json_escape_for_that_marker_only(self):
        config = {'jsonEscape': 'true', 'markerEncodings': {'m': 'JSON_VALUE'}}
        self.assertEqual(index.encode_marker_value('m', 'a"b', config), '"a\\"b"')
        self.assertEqual(index.encode_marker_value('other', 'a"b', config), 'a\\"b')

    def test_string_encodings_reject_non_strings_without_revealing_the_value(self):
        for encoding in ['LITERAL', 'YAML_STRING']:
            with self.subTest(encoding=encoding):
                with self.assertRaises(ValueError) as cm:
                    index.encode_marker_value('m', ['secret-value'], {'markerEncodings': {'m': encoding}})
                self.assertNotIn('secret-value', str(cm.exception))

    def test_unknown_marker_encoding_is_rejected(self):
        with self.assertRaises(ValueError):
            index.encode_marker_value('m', 'x', {'markerEncodings': {'m': 'SOMETHING_NEW'}})

    def test_marker_substitution(self):
        outdir = tempfile.mkdtemp()

        invoke_handler("Create", {
            "SourceBucketNames": ["<source-bucket>", "<source2>"],
            "SourceObjectKeys": ["<source-object-key>", "<source2-object-key>"],
            "DestinationBucketName": "<dest-bucket-name>",
            "Prune": "false",
            "SourceMarkers": [
                { "_marker1_": "value1-source1", "_marker2_": "value2-source1" },
                { "_marker1_": "value1-source2" },
            ],
        }, outdir=outdir)

        # outdir is expected to have a single directory that contains the workdir
        files = os.listdir(outdir)
        self.assertEqual(len(files), 1) # defensive

        workdir = os.path.join(outdir, files[0], "contents")

        with open(os.path.join(workdir, "test.txt"), "r") as file:
            self.assertEqual(file.read().rstrip(), "Hello, value1-source2 world")

        with open(os.path.join(workdir, "subfolder", "boom.txt"), "r") as file:
            self.assertEqual(file.read().rstrip(), "Another value1-source2 file with _marker2_ hey!\nLine 2 with value1-source2 again :-)")


    def test_output_object_version_ids(self):
        # extract=false, flag on: handler head_objects the destination key and returns its VersionId
        head_calls = []
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'HeadObject':
                head_calls.append(kwarg)
                return {'VersionId': '<version-id>'}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Create", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "Extract": "false",
                "OutputObjectVersionIds": "true",
            })

        self.assertEqual(resp["Data"]["SourceObjectVersionIds"], ["<version-id>"])
        self.assertEqual(len(head_calls), 1)
        self.assertEqual(head_calls[0]["Bucket"], "<dest-bucket-name>")
        self.assertEqual(head_calls[0]["Key"], "<source-object-key>")

    def test_output_object_version_ids_with_prefix(self):
        # destination key is "<prefix>/<basename(source key)>" (prefix already has a trailing slash)
        head_calls = []
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'HeadObject':
                head_calls.append(kwarg)
                return {'VersionId': '<version-id>'}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Create", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["some/path/object.zip"],
                "DestinationBucketName": "<dest-bucket-name>",
                "DestinationBucketKeyPrefix": "my-prefix/",
                "Extract": "false",
                "OutputObjectVersionIds": "true",
            })

        self.assertEqual(resp["Data"]["SourceObjectVersionIds"], ["<version-id>"])
        self.assertEqual(head_calls[0]["Key"], "my-prefix/object.zip")

    def test_output_object_version_ids_prefix_without_trailing_slash(self):
        # `aws s3 sync <dir> s3://bucket/my-prefix` writes objects at "my-prefix/<name>", so the
        # handler must insert the "/" it would otherwise be missing (regression guard).
        head_calls = []
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'HeadObject':
                head_calls.append(kwarg)
                return {'VersionId': '<version-id>'}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Create", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["some/path/object.zip"],
                "DestinationBucketName": "<dest-bucket-name>",
                "DestinationBucketKeyPrefix": "my-prefix",
                "Extract": "false",
                "OutputObjectVersionIds": "true",
            })

        self.assertEqual(resp["Data"]["SourceObjectVersionIds"], ["<version-id>"])
        self.assertEqual(head_calls[0]["Key"], "my-prefix/object.zip")

    def test_output_object_version_ids_multiple_sources(self):
        # positionally matches SourceObjectKeys
        versions = {"<key1>": "<v1>", "<key2>": "<v2>"}
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'HeadObject':
                return {'VersionId': versions[kwarg["Key"]]}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Create", {
                "SourceBucketNames": ["<source-bucket1>", "<source-bucket2>"],
                "SourceObjectKeys": ["<key1>", "<key2>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "Extract": "false",
                "OutputObjectVersionIds": "true",
            })

        self.assertEqual(resp["Data"]["SourceObjectVersionIds"], ["<v1>", "<v2>"])

    def test_output_object_version_ids_unversioned_bucket_returns_empty(self):
        # head_object on an unversioned bucket returns no VersionId -> empty string
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'HeadObject':
                return {}
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Create", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "Extract": "false",
                "OutputObjectVersionIds": "true",
            })

        self.assertEqual(resp["Data"]["SourceObjectVersionIds"], [""])

    def test_output_object_version_ids_missing_object_returns_empty(self):
        # a filtered-out (absent) destination object 404s on head_object -> empty string, no failure
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'HeadObject':
                raise ClientError({'Error': {'Code': '404', 'Message': 'Not Found'}}, operation_name)
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Create", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "Extract": "false",
                "OutputObjectVersionIds": "true",
            })

        self.assertEqual(resp["Data"]["SourceObjectVersionIds"], [""])

    def test_no_object_version_ids_when_flag_absent(self):
        # default: no HeadObject calls are made and the attribute is not returned
        def mock_make_api_call(self, operation_name, kwarg):
            raise Exception("no S3 API call should be made when OutputObjectVersionIds is not set, got %s" % operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Create", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "Extract": "false",
            })

        self.assertNotIn("SourceObjectVersionIds", resp["Data"])

    def test_object_version_ids_on_delete_returns_empty(self):
        # on delete the objects are gone; when requested the attribute is present as []
        def mock_make_api_call(self, operation_name, kwarg):
            if operation_name == 'GetBucketTagging':
                return {'TagSet': [{'Key': 'random-key', 'Value': '<logical-resource-id>'}]}
            if operation_name == 'HeadObject':
                raise Exception("HeadObject should not be called on delete")
            raise ClientError({'Error': {'Code': '500', 'Message': 'Unsupported operation'}}, operation_name)

        with patch('botocore.client.BaseClient._make_api_call', new=mock_make_api_call):
            resp = invoke_handler("Delete", {
                "SourceBucketNames": ["<source-bucket>"],
                "SourceObjectKeys": ["<source-object-key>"],
                "DestinationBucketName": "<dest-bucket-name>",
                "Extract": "false",
                "OutputObjectVersionIds": "true",
                "RetainOnDelete": "false",
            }, physical_id="<physicalid>")

        self.assertEqual(resp["Data"]["SourceObjectVersionIds"], [])

    # asserts that a given list of "aws xxx" commands have been invoked (in order)
    def assertAwsCommands(self, *expected):
        actual = read_aws_out()
        self.assertEqual(actual, list(expected))

# ==================================================================================================
# helpers

#
# reads "aws.out" and returns a list of "aws" commands (as strings)
def read_aws_out():
    if not os.path.exists("aws.out"):
        return []

    with open("aws.out") as f:
        return [json.loads(l) for l in f.read().splitlines()]

#
# invokes the handler under test
#   requestType: CloudFormation request type ("Create", "Update", "Delete")
#   resourceProps: map to pass to "ResourceProperties"
#   expected_status: "SUCCESS" or "FAILED"
def invoke_handler(requestType, resourceProps, old_resource_props=None, physical_id=None, expected_status='SUCCESS', outdir=None):
    response_url = 'http://<response-url>'

    event={
        'ResponseURL': response_url,
        'StackId': '<stack-id>',
        'RequestId': '<request-id>',
        'LogicalResourceId': '<logical-resource-id>',
        'RequestType': requestType,
        'ResourceProperties': resourceProps
    }

    if old_resource_props:
        event['OldResourceProperties'] = old_resource_props

    if physical_id:
        event['PhysicalResourceId'] = physical_id

    class ContextMock: log_stream_name = 'log_stream'
    class ResponseMock:
      reason = 'OK'
      # needed because the context manager calls this
      close = lambda _: _

    context = ContextMock()
    index.urlopen = MagicMock(return_value=ResponseMock())

    # control the output directory and skip cleanup so we can examine the output
    if outdir:
        os.environ[index.ENV_KEY_MOUNT_PATH] = outdir
        os.environ[index.ENV_KEY_SKIP_CLEANUP] = "1"

    #--------------------
    # invoke the handler
    #--------------------
    index.handler(event, context)

    index.urlopen.assert_called_once()
    (pos_args, _) = index.urlopen.call_args

    actual_request = pos_args[0]
    actual_url = actual_request.full_url
    actual_data = actual_request.data
    actual_method = actual_request.method

    if actual_url != response_url:
        raise Exception("Invalid url used for sending CFN response. expected=%s actual=%s" % (response_url, actual_url))

    if actual_method != 'PUT':
        raise Exception("Invalid method used for sending CFN response. expected=PUT actual=%s" % (actual_method,))

    resp = json.loads(actual_data)

    def assert_field(name, expect=None):
        value=resp.get(name)

        if not expect:
            if not resp.get(name):
                raise Exception("Missing '%s' field from response: %s" % (name, resp))
        elif expect and value != expect:
            raise Exception("Expecting response field '%s' to be '%s' but got '%s'.\n%s" % (name, expect, value, json.dumps(resp, indent=2)))

    assert_field('Status', expected_status)
    assert_field('Reason')
    assert_field('PhysicalResourceId')
    assert_field('StackId', '<stack-id>')
    assert_field('RequestId', '<request-id>')
    assert_field('LogicalResourceId', '<logical-resource-id>')

    return resp

if __name__ == '__main__':
    unittest.main()