"""The private place for reports the owner hands in. Only the server holds its key.

A browser gets a link to put one file there, and GitHub's load gets a link to
read that one file. Both end by themselves. The store is a bucket of its own, so
its key opens nothing else we keep.
"""
from __future__ import annotations

import os
import re
from functools import lru_cache
from typing import Callable, Optional

SETTINGS = ("HANDED_IN_R2_ENDPOINT", "HANDED_IN_R2_BUCKET", "HANDED_IN_R2_ACCESS_KEY", "HANDED_IN_R2_SECRET_KEY")
ENDPOINT = re.compile(r"https://[a-f0-9]{32}(?:\.(?:eu|us))?\.r2\.cloudflarestorage\.com")
PDF = "application/pdf"
CHUNK = 256 * 1024


class StoreFailed(Exception):
    """The store said no, or nothing. None of its own words are passed on: they can hold a link."""


class Store:
    def __init__(self, client, bucket: str):
        self.client, self.bucket = client, bucket

    def _ask(self, what: str, **more):
        try:
            return getattr(self.client, what)(Bucket=self.bucket, **more)
        except Exception as error:
            raise StoreFailed(type(error).__name__) from None

    def _link(self, method: str, seconds: int, **given) -> str:
        try:
            return self.client.generate_presigned_url(method, Params={"Bucket": self.bucket, **given}, ExpiresIn=seconds)
        except Exception as error:
            raise StoreFailed(type(error).__name__) from None

    def link_to_put(self, key: str, size: int, seconds: int) -> dict:
        """For one file of this size. The store refuses a second one under the same name."""
        url = self._link("put_object", seconds, Key=key, ContentLength=size, ContentType=PDF, IfNoneMatch="*")
        signed = re.search(r"[?&]X-Amz-SignedHeaders=([^&]+)", url)
        if signed is None or not {"content-length", "content-type", "if-none-match"} <= set(signed[1].split("%3B")):
            raise StoreFailed("the size or the one-time rule isn't part of the link")
        return {"url": url, "headers": {"Content-Type": PDF, "If-None-Match": "*"}}

    def link_to_read(self, key: str, seconds: int) -> str:
        return self._link("get_object", seconds, Key=key)

    def size(self, key: str) -> Optional[int]:
        """How big the file there is. ``None`` when there is none."""
        try:
            return self.client.head_object(Bucket=self.bucket, Key=key)["ContentLength"]
        except Exception as error:
            if getattr(error, "response", {}).get("ResponseMetadata", {}).get("HTTPStatusCode") == 404:
                return None
            raise StoreFailed(type(error).__name__) from None

    def read(self, key: str, most: int, each: Callable[[bytes], object]) -> int:
        """Hand over the file a piece at a time, so it is never whole in the server's memory."""
        body, count = self._ask("get_object", Key=key)["Body"], 0
        try:
            while piece := body.read(CHUNK):
                count += len(piece)
                if count > most:
                    raise StoreFailed("too big")
                each(piece)
        except StoreFailed:
            raise
        except Exception as error:
            raise StoreFailed(type(error).__name__) from None
        finally:
            body.close()
        return count

    def delete(self, key: str) -> None:
        self._ask("delete_object", Key=key)


@lru_cache(maxsize=1)
def _made(endpoint: str, bucket: str, access: str, secret: str) -> Store:
    import boto3
    from botocore.config import Config

    return Store(boto3.client(
        "s3", endpoint_url=endpoint, region_name="auto", aws_access_key_id=access, aws_secret_access_key=secret,
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}, connect_timeout=5, read_timeout=20,
                      retries={"total_max_attempts": 2, "mode": "standard"})), bucket)


def store() -> Optional[Store]:
    """``None`` until all four settings are there and make sense."""
    endpoint, bucket, access, secret = (os.getenv(name, "").strip() for name in SETTINGS)
    if not (ENDPOINT.fullmatch(endpoint.rstrip("/")) and re.fullmatch(r"[a-z0-9][a-z0-9-]{1,61}[a-z0-9]", bucket)
            and access and secret):
        return None
    return _made(endpoint.rstrip("/"), bucket, access, secret)
