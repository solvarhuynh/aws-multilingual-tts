import importlib.util
import io
from contextlib import redirect_stdout
from pathlib import Path
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location('ocr_setup', Path(__file__).resolve().parents[3] / 'deployment/scripts/azure.py')
setup = importlib.util.module_from_spec(spec)
spec.loader.exec_module(setup)


class OcrDeploymentTest(unittest.TestCase):
    def test_default_plan_preserves_settings_and_explicit_flags_only_set_ocr(self):
        self.assertEqual(setup.ocr_overrides(), {})
        self.assertEqual(setup.ocr_overrides('true', 'gemini-3.5-flash-lite', 30, '/tts/dev/gemini'), {
            'GeminiOcrEnabled': 'true', 'GeminiOcrModel': 'gemini-3.5-flash-lite',
            'OcrDailyCallLimit': '30', 'GeminiApiParameterName': '/tts/dev/gemini'})
        self.assertEqual(setup.ocr_overrides('false'), {'GeminiOcrEnabled': 'false'})

    def test_rejects_api_key_as_parameter_and_invalid_model_or_limits(self):
        for args in [('yes',), (None, 'https://model'), (None, None, 0), (None, None, True),
                     (None, None, 10001), (None, None, None, 'private-api-key')]:
            with self.subTest(args=args), self.assertRaises(ValueError): setup.ocr_overrides(*args)

    def test_sydney_gemini_parameter_must_match_lambda_scope(self):
        with patch.multiple(setup, SYDNEY_ACCOUNT='123456789012', PARAMETER_PREFIX='/tts/sydney/'):
            self.assertEqual(setup.ocr_overrides(parameter='/tts/sydney/gemini'),
                             {'GeminiApiParameterName': '/tts/sydney/gemini'})
            with self.assertRaises(ValueError):
                setup.ocr_overrides(parameter='/tts/dev/gemini')

    def test_artifact_bucket_uses_regional_location_constraint(self):
        account = '123456789012'
        for env, region in [('dev', 'us-east-1'), ('sydney', 'ap-southeast-2')]:
            with self.subTest(region=region), patch.multiple(setup, ENV=env, AWS_REGION=region), \
                    patch.object(setup, 'aws', side_effect=[setup.AwsError('404', ''), None]) as aws:
                name = f'tts-artifact-{env}-{account}'
                self.assertEqual(setup.artifact_bucket(account), name)
                expected = {'Bucket': name}
                if region != 'us-east-1':
                    expected['CreateBucketConfiguration'] = {'LocationConstraint': region}
                aws.assert_called_with('s3', 'create-bucket', payload=expected)

    def test_sdk_activation_requires_sydney(self):
        with patch.object(setup, 'SYDNEY_ACCOUNT', ''), patch.object(setup, 'aws') as aws:
            with self.assertRaisesRegex(ValueError, 'TTS_SYDNEY_ACCOUNT'):
                setup.plan(enable_aws_services=True)
            aws.assert_not_called()

    def test_nested_changeset_previews_additions_and_guards_table_replacement(self):
        root = {'Changes': [{'ResourceChange': {'Action': 'Modify', 'LogicalResourceId': 'Storage',
                'ResourceType': 'AWS::CloudFormation::Stack', 'ChangeSetId': 'nested'}}]}
        table = {'Action': 'Add', 'LogicalResourceId': 'JobsTable', 'ResourceType': 'AWS::DynamoDB::Table'}
        child = {'Changes': [{'ResourceChange': table}]}
        with patch.object(setup, 'aws', return_value=child) as aws, redirect_stdout(io.StringIO()) as output:
            setup.show_changes(root)
            aws.assert_called_once_with('cloudformation', 'describe-change-set', '--change-set-name', 'nested')
            self.assertIn('Add JobsTable', output.getvalue())
            table.update(Action='Modify', Replacement='True')
            with self.assertRaisesRegex(ValueError, 'xóa/thay tài nguyên'):
                setup.show_changes(root)
