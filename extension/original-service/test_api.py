import base64
import io
import os
import socket
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from PIL import Image
from app import app
from network import public_url,search

class ApiTests(unittest.TestCase):
    def setUp(self):
        self.client=TestClient(app);data=io.BytesIO();Image.new('RGB',(16,12)).save(data,format='PNG');self.image=base64.b64encode(data.getvalue()).decode()
    def test_rejects_page_origins_and_rebinding_hosts(self):
        self.assertEqual(self.client.get('/health',headers={'origin':'https://spoter.ge'}).status_code,403)
        self.assertEqual(self.client.get('/health',headers={'host':'example.invalid'}).status_code,403)
    def test_refuses_answer_metadata_and_file_paths(self):
        self.assertEqual(self.client.post('/v1/register',json={'game':self.image,'candidate':self.image,'actualX':900}).status_code,422)
        self.assertEqual(self.client.post('/v1/register',json={'path':'/private/file.png'}).status_code,422)
    def test_public_fetch_denies_private_dns_and_credentials(self):
        for address in ['127.0.0.1','10.0.0.1','169.254.169.254','::1']:
            with patch('socket.getaddrinfo',return_value=[(socket.AF_INET,socket.SOCK_STREAM,6,'',(address,443))]):
                with self.assertRaises(ValueError):public_url('https://example.org/image.jpg')
        for url in ['http://example.org/a.jpg','https://user:password@example.org/a.jpg','https://example.org:9000/a.jpg']:
            with self.assertRaises(ValueError):public_url(url)
    def test_no_external_search_without_key(self):
        with patch.dict(os.environ,{},clear=True),patch('network.httpx.Client') as network:
            with self.assertRaises(ValueError):search(b'not-relevant')
            network.assert_not_called()
    def test_unknown_actions_and_unsupported_rasters(self):
        self.assertEqual(self.client.post('/v1/wrong',json={}).status_code,404)
        self.assertEqual(self.client.post('/v1/balls',json={'candidate':base64.b64encode(b'<html>answer</html>').decode()}).status_code,422)
    def test_provider_adapter_uses_documented_upload_contract(self):
        class Response:
            def __init__(self,data):self.data=data
            def raise_for_status(self):pass
            def json(self):return self.data
        class Client:
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def post(self,url,**kwargs):
                self_ref.assertEqual(url,'https://serpapi.com/image');self_ref.assertIn('image',kwargs['files']);return Response({'image_id':'test-only-id'})
            def get(self,url,**kwargs):
                self_ref.assertEqual(kwargs['params']['engine'],'google_lens');self_ref.assertEqual(kwargs['params']['image_id'],'test-only-id')
                return Response({'visual_matches':[{'image':'https://example.org/candidate.jpg','link':'https://example.org/page','thumbnail':'https://example.org/thumb.jpg','image_width':1200,'image_height':800}]})
        self_ref=self
        with patch.dict(os.environ,{'SERPAPI_API_KEY':'test-only-not-a-real-key'}),patch('network.httpx.Client',return_value=Client()):
            result=search(b'unit-test-contract-only');self.assertEqual(result[0]['width'],1200)
if __name__=='__main__':unittest.main()
