import contextlib
import io
import json
import os
from pathlib import Path
import struct
import tempfile
import threading
import time
import unittest
from unittest.mock import patch
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen
import zlib

from deployment.local.runtime import server


def png_cover():
    def chunk(name, payload):
        value = name + payload
        return struct.pack('>I', len(payload)) + value + struct.pack('>I', zlib.crc32(value) & 0xffffffff)
    header = struct.pack('>IIBBBBB', 2, 3, 8, 6, 0, 0, 0)
    pixels = b''.join(b'\0\xff\0\0\xff\xff\0\0\xff' for _ in range(3))
    return b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header) + chunk(b'IDAT', zlib.compress(pixels)) + chunk(b'IEND', b'')


def multipart(fields, image):
    boundary = 'local-cover-boundary'
    chunks = []
    for name, value in fields.items():
        chunks += [f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n'.encode(),
                   str(value).encode(), b'\r\n']
    chunks += [f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="cover.png"\r\nContent-Type: image/png\r\n\r\n'.encode(),
               image, f'\r\n--{boundary}--\r\n'.encode()]
    return b''.join(chunks), f'multipart/form-data; boundary={boundary}'


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        stack = contextlib.ExitStack()
        self.addCleanup(stack.close)
        self.output = stack.enter_context(contextlib.redirect_stdout(io.StringIO()))
        data = Path(stack.enter_context(tempfile.TemporaryDirectory()))
        env = data / '.env.local'
        env.write_text('DEMO_TOKEN=fixture-demo\nAZURE_SPEECH_KEY=fixture-key\n')
        registry = {'_region': 'eastasia', 'vi-VN': {
            'provider': 'azure', 'languageCode': 'vi-VN', 'speedRange': [0.7, 1.2],
            'voices': [{'id': 'vi-VN-HoaiMyNeural', 'gender': 'F'}],
        }}
        (data / 'voices.azure.json').write_text(json.dumps(registry))
        stack.enter_context(patch.object(server, 'DATA', data))
        self.runtime = stack.enter_context(server.Runtime(server.settings(env)))
        from providers.azure import OPENER
        self.request = stack.enter_context(patch.object(OPENER, 'open', side_effect=AssertionError('Network forbidden')))

    def call(self, method, path, body=None, query=None, token='fixture-demo'):
        result = self.runtime.router.handler({
            'version': '2.0', 'rawPath': path, 'requestContext': {'http': {'method': method}},
            'headers': {'X-Demo-Token': token}, 'queryStringParameters': query,
            'body': json.dumps(body) if body else None,
        }, server.LocalContext())
        return result['statusCode'], json.loads(result['body'])

    def synthesize(self, **overrides):
        status, job = self.call('POST', '/synthesize', {
            'text': 'Nội dung fixture riêng tư.', 'lang': 'vi-VN',
            'voice': 'vi-VN-HoaiMyNeural', 'speed': 0.9, **overrides,
        })
        self.assertEqual(status, 202)
        deadline = time.monotonic() + 5
        while time.monotonic() < deadline:
            status, result = self.call('GET', '/jobs/' + job['jobId'])
            self.assertEqual(status, 200)
            if result['status'] in {'DONE', 'FAILED'}:
                return result
            time.sleep(0.02)
        self.fail('Local job did not reach a terminal state')

    def response(self):
        response = io.BytesIO(b'ID3\x04fixture-audio')
        response.headers = {'Content-Type': 'audio/mpeg'}
        return response

    def test_typo_review_via_router_and_rotating_ssm_keys(self):
        import boto3
        import correction
        boto3.client('ssm', region_name='us-east-1').put_parameter(
            Name='/local/typo', Value='test-one,test-two', Type='SecureString')
        with patch.dict(os.environ, GEMINI_TYPO_ENABLED='true', GEMINI_TYPO_MODEL='gemini-test',
                        GEMINI_API_PARAMETER_NAME='/local/typo'), patch.object(correction, '_cached_name', None), \
                patch.object(correction._opener, 'open') as provider:
            for lang, original, corrected in [('vi', 'Xin chàoo mọi người.', 'Xin chào mọi người.'),
                                               ('en-GB', 'Helllo everyone.', 'Hello everyone.')]:
                blocks = [{'type': 'text', 'text': json.dumps({'correctedText': corrected})}]
                result = {'outputs': blocks} if lang == 'vi' else {'steps': [{'type': 'model_output', 'content': blocks}]}
                provider.reset_mock()
                provider.side_effect = [HTTPError('', 429, 'limited', {}, None),
                                        io.BytesIO(json.dumps(dict(result, status='completed')).encode())]
                status, body = self.call('POST', '/text/correct', {'text': original, 'lang': lang})
                self.assertEqual((status, body['status'], body['correctedText']), (200, 'checked', corrected))
                self.assertTrue(body['changes'])
                self.assertEqual([c.args[0].get_header('X-goog-api-key') for c in provider.call_args_list],
                                 ['test-one', 'test-two'])
            provider.side_effect = TimeoutError()
            status, body = self.call('POST', '/text/correct', {'text': original, 'lang': lang})
            self.assertEqual((status, body['status'], body['correctedText']), (200, 'skipped', original))
            self.assertEqual(self.call('GET', '/history')[1]['items'], [])

    def test_member_cannot_read_or_delete_another_recording(self):
        import hashlib
        access = ";".join(f"m{i}:full:" + hashlib.sha256(str(i).encode()).hexdigest() for i in (1, 2))
        with patch.dict(os.environ, {"MEMBER_ACCESS": access}):
            self.request.side_effect = None
            self.request.return_value = self.response()
            status, job = self.call("POST", "/synthesize", {
                "text": "Một bản thu.", "lang": "vi-VN", "voice": "vi-VN-HoaiMyNeural", "speed": 1,
            }, token="1")
            self.assertEqual(status, 202)
            job_id = job["jobId"]
            for _ in range(100):
                status, result = self.call("GET", "/jobs/" + job_id, token="1")
                self.assertEqual(status, 200, result.get("error"))
                if result.get("status") == "DONE":
                    break
                time.sleep(0.02)
            self.assertEqual(result["status"], "DONE")
            for other in ("2", "fixture-demo"):
                self.assertEqual(self.call("GET", "/jobs/" + job_id, token=other)[0], 404)
                self.assertEqual(self.call("DELETE", "/history/" + job_id, token=other)[0], 200)
                self.assertNotIn(job_id, str(self.call("GET", "/history", token=other)))
            self.assertEqual(self.call("GET", "/jobs/" + job_id, token="1")[0], 200)

    def test_launcher_only_connects_automatically_on_loopback(self):
        self.runtime.values['LOCAL_PUBLIC_URL'] = 'http://192.168.5.2:8000'
        handler = server.handler_class(self.runtime, trusted_loopback=True)
        with server.ThreadingHTTPServer(('127.0.0.1', 0), handler) as http:
            thread = threading.Thread(target=http.serve_forever, daemon=True)
            thread.start()
            url = f'http://127.0.0.1:{http.server_port}/voices'
            try:
                with urlopen(Request(url, headers={'X-Demo-Token': 'stale-browser-value'}), timeout=5) as response:
                    self.assertEqual(response.status, 200)
                for headers, expected in [
                    ({'Sec-Fetch-Site': 'cross-site'}, 401),
                    ({'Origin': 'https://unrelated.example'}, 403),
                    ({'Host': '192.168.5.2', 'X-Forwarded-For': '127.0.0.1'}, 401),
                ]:
                    with self.subTest(headers=headers), self.assertRaises(HTTPError) as error:
                        urlopen(Request(url, headers=headers), timeout=5)
                    self.assertEqual(error.exception.code, expected)
                    error.exception.close()
            finally:
                http.shutdown()
                thread.join(timeout=5)

    def test_timeout_twice_becomes_failed_in_polling_and_history(self):
        self.request.side_effect = URLError(TimeoutError('private-network-detail'))
        result = self.synthesize()
        self.assertEqual(result['status'], 'FAILED')
        self.assertIn('thời gian chờ', result['error'])
        self.assertIsNone(result['audioUrl'])
        self.assertEqual(self.request.call_count, 2)
        self.assertTrue(all(0 < call.kwargs['timeout'] <= 60 for call in self.request.call_args_list))
        _, history = self.call('GET', '/history')
        self.assertEqual(history['items'][0]['status'], 'FAILED')
        self.assertNotIn('private-network-detail', json.dumps(result))
        self.assertNotIn('Nội dung fixture', self.output.getvalue())
        self.assertNotIn('fixture-key', self.output.getvalue())
        _, deleted = self.call('DELETE', '/history/' + result['jobId'])
        self.assertTrue(deleted['deleted'])

    def test_timeout_then_success_uses_same_job_and_stops_after_two_calls(self):
        self.request.side_effect = [TimeoutError('network'), self.response()]
        result = self.synthesize()
        self.assertEqual(result['status'], 'DONE')
        self.assertEqual(result['progress'], {'done': 1, 'total': 1})
        self.assertEqual(self.request.call_count, 2)
        _, history = self.call('GET', '/history')
        self.assertEqual([item['jobId'] for item in history['items']], [result['jobId']])

    def test_success_requires_no_retry(self):
        self.request.side_effect = None
        self.request.return_value = self.response()
        result = self.synthesize()
        self.assertEqual(result['status'], 'DONE')
        self.assertEqual(self.request.call_count, 1)

    def test_polly_mp3_and_dynamodb_jobs_share_existing_s3_history(self):
        import boto3
        from providers import polly
        from tts_common import db, job_table

        self.request.side_effect = None
        self.request.return_value = self.response()
        legacy = self.synthesize()['jobId']
        self.assertEqual(self.call('GET', '/voices', token='wrong')[0], 401)
        self.assertFalse(any(p['id'] == 'polly' for p in self.call('GET', '/voices')[1]['providers']))

        table = boto3.resource('dynamodb').create_table(
            TableName='tts-jobs-sydney', BillingMode='PAY_PER_REQUEST',
            KeySchema=[{'AttributeName': 'userId', 'KeyType': 'HASH'}, {'AttributeName': 'jobId', 'KeyType': 'RANGE'}],
            AttributeDefinitions=[{'AttributeName': field, 'AttributeType': 'S'} for field in ('userId', 'jobId')],
        )
        self.addCleanup(job_table.table.cache_clear)
        mp3 = self.response()
        audio_bytes = mp3.getvalue()
        with patch.dict(os.environ, {'POLLY_ENABLED': 'true'}), \
                patch.object(self.runtime.config, 'JOBS_TABLE', table.name), \
                patch.object(polly, 'polly_client') as client:
            client.return_value.synthesize_speech.return_value = {'AudioStream': mp3}
            catalog = self.call('GET', '/voices')[1]
            entry = next(group for group in catalog['providers'] if group['id'] == 'polly')
            self.assertTrue(entry['enabled'])
            result = self.synthesize(text='Welcome & enjoy.', lang='en-US', voice='Joanna', provider='polly')
            self.assertEqual((result['status'], result['provider'], result['engine']), ('DONE', 'polly', 'standard'))
            client.return_value.synthesize_speech.assert_called_once_with(
                Engine='standard', LanguageCode='en-US', VoiceId='Joanna',
                Text='<speak><prosody rate="90%">Welcome &amp; enjoy.</prosody></speak>',
                TextType='ssml', OutputFormat='mp3', SampleRate='22050',
            )
            job_id = result['jobId']
            key = {'userId': 'demo', 'jobId': job_id}
            metadata = table.get_item(Key=key)['Item']
            self.assertEqual((metadata['status'], metadata['provider']), ('DONE', 'polly'))
            self.assertGreater(metadata['expiresAt'], time.time())
            self.assertTrue(result['audioUrl'])
            audio = self.runtime.s3.get_object(Bucket=self.runtime.config.AUDIO_BUCKET, Key=metadata['audioKey'])
            self.assertEqual(audio['Body'].read(), audio_bytes)
            self.assertEqual(self.runtime.s3.list_objects_v2(
                Bucket=self.runtime.config.JOBS_BUCKET, Prefix=f'jobs/demo/{job_id}',
            )['KeyCount'], 0)
            first = self.call('GET', '/history', query={'limit': '1'})[1]
            self.assertEqual(first['items'][0]['jobId'], job_id)
            second = self.call('GET', '/history', query={'limit': '1', 'cursor': first['nextCursor']})[1]
            self.assertEqual(second['items'][0]['jobId'], legacy)
            self.assertEqual(self.call('GET', '/stats')[1]['totalJobs'], 2)

            current = db._read('demo', job_id)
            db._write(current, audioKey=metadata['audioKey'])
            with self.assertRaises(db.JobConflict):
                db._write(current, status='FAILED')
            self.assertEqual(self.call('DELETE', '/history/' + job_id), (200, {'deleted': True}))
            self.assertNotIn('Item', table.get_item(Key=key))
            self.assertEqual(self.call('GET', '/jobs/' + job_id)[0], 404)
            self.assertEqual(self.call('GET', '/jobs/' + legacy)[0], 200)

    def test_story_cover_uses_local_moto_bridge_not_aws_s3_url(self):
        image = png_cover()
        _, project = self.call('POST', '/audiobooks',
            {'title': 'Local', 'sourceLang': 'vi-VN', 'targetLang': 'vi-VN'})
        pid = project['projectId']
        _, ticket = self.call('POST', f'/audiobooks/{pid}/cover-upload',
            {'contentType': 'image/png', 'sizeBytes': len(image), 'version': project['version']})
        self.assertEqual(ticket['url'], 'http://127.0.0.1:8000/local/story-cover-upload')
        body, content_type = multipart(ticket['fields'], image)
        self.runtime.accept_cover_upload(body, content_type)
        status, saved = self.call('POST', f'/audiobooks/{pid}/cover',
            {'uploadId': ticket['uploadId'], 'version': ticket['version']})
        self.assertEqual(status, 200)
        cover = saved['project']['cover']
        self.assertTrue(cover['url'].startswith('http://127.0.0.1:8000/local/story-cover/'))
        self.assertNotIn('amazonaws.com', cover['url'])
        from urllib.parse import parse_qs, urlsplit
        self.assertEqual(self.runtime.cover(pid, parse_qs(urlsplit(cover['url']).query)), (image, 'image/png'))
        query = parse_qs(urlsplit(cover['url']).query)
        query['signature'] = ['0' * 64]
        self.assertIsNone(self.runtime.cover(pid, query))

    def test_chapter_audio_uses_signed_local_links_and_rejects_tampering(self):
        from urllib.parse import parse_qs, urlsplit
        from tts_common import story_chapter_audio
        key = 'audio/demo/audiobooks/' + '/'.join(['a' * 32, 'b' * 32, 'c' * 32, 'd' * 64]) + '.mp3'
        self.runtime.s3.put_object(Bucket=self.runtime.config.AUDIO_BUCKET, Key=key, Body=b'fixture-mp3')
        for url in (self.runtime.audio_url(key), story_chapter_audio.download_url(key, 2, 'Truyện mới')):
            self.assertNotIn('amazonaws.com', url)
            parsed = urlsplit(url); query = parse_qs(parsed.query)
            media_id = parsed.path.removeprefix('/media/')
            self.assertEqual(self.runtime.audio(media_id, query), b'fixture-mp3')
            if 'download' in query:
                self.assertIn('filename*=', query['download'][0])
                query['download'] = ['attachment; filename="tampered.mp3"']
            else:
                query['expires'] = ['1']
            self.assertIsNone(self.runtime.audio(media_id, query))
        with self.assertRaises(ValueError):
            self.runtime.audio_url('audio/demo/audiobooks/../../private.mp3')

    def test_enabled_clone_requires_explicit_model_and_cache_paths(self):
        with tempfile.TemporaryDirectory() as temporary:
            path = Path(temporary) / '.env.local'
            path.write_text('DEMO_TOKEN=fixture\nVOICE_CLONE_ENABLED=true\n')
            with self.assertRaisesRegex(ValueError, 'VOICE_CLONE_MODEL_DIR'):
                server.settings(path)


if __name__ == '__main__':
    unittest.main()
