"""Protocol/security tests. Numerical model execution is covered by the blind benchmark."""
import base64
import io
import unittest
from unittest.mock import patch
from fastapi.testclient import TestClient
from PIL import Image
from app import app, Head

class ServiceTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)  # no lifespan: no model substituted for accuracy tests
        image = Image.new("RGB", (16, 12))
        data = io.BytesIO()
        image.save(data, format="PNG")
        self.payload = {"image": base64.b64encode(data.getvalue()).decode(),
                        "heads": [{"id": "p1", "box": [0.1, 0.2, 0.5, 0.7]}]}
    def test_rejects_web_origins_and_rebinding_hosts(self):
        self.assertEqual(self.client.post("/v1/predict", json=self.payload, headers={"origin": "https://spoter.ge"}).status_code, 403)
        self.assertEqual(self.client.get("/health", headers={"host": "attacker.invalid"}).status_code, 403)
    def test_forbids_answer_metadata_and_image_paths(self):
        self.assertEqual(self.client.post("/v1/predict", json={**self.payload, "actual": {"x": 1, "y": 2}}).status_code, 422)
        self.assertEqual(self.client.post("/v1/predict", json={"path": "/private/photo.png", "heads": self.payload["heads"]}).status_code, 422)
    def test_rejects_invalid_regions_and_rasters(self):
        bad = {**self.payload, "heads": [{"id": "p", "box": [0.7, 0.2, 0.1, 0.8]}]}
        self.assertEqual(self.client.post("/v1/predict", json=bad).status_code, 422)
        self.assertEqual(self.client.post("/v1/predict", json={**self.payload, "image": "<html>answer</html>"}).status_code, 422)
    def test_limits_request_size(self):
        response = self.client.post("/v1/predict", content="x", headers={"content-length": "12000001"})
        self.assertEqual(response.status_code, 413)
    def test_duplicate_player_ids_rejected(self):
        data={**self.payload, "heads":self.payload["heads"]*2}
        self.assertEqual(self.client.post("/v1/predict",json=data).status_code,422)
    def test_protocol_dimensions_and_bounded_maps(self):
        # Stub exercises HTTP plumbing only, never benchmark output.
        with patch("app.infer",return_value=[{"id":"p1","heatmap":[0.0]*4096,"inFrame":None,"model":"protocol-test"}]):
            result=self.client.post("/v1/predict",json=self.payload)
        self.assertEqual(result.status_code,200)
        self.assertEqual(result.json()["size"],{"width":16,"height":12})
        self.assertEqual(len(result.json()["players"][0]["heatmap"]),4096)
if __name__ == "__main__":
    unittest.main()
