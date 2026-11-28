import json
from functools import lru_cache

import boto3

from . import config


class VersionConflict(Exception):
    pass


@lru_cache(maxsize=1)
def table():
    return boto3.resource("dynamodb").Table(config.JOBS_TABLE)


def read(user_id, job_id):
    item = table().get_item(Key={"userId": user_id, "jobId": job_id}, ConsistentRead=True).get("Item")
    return json.loads(item["payload"]) if item is not None else None


def put(data, previous_version=None):
    jobs = table()
    item = {key: data[key] for key in ("userId", "jobId", "version", "status", "expiresAt")}
    item.update({key: data[key] for key in ("provider", "lang", "voice", "audioKey", "charCount") if data.get(key) is not None})
    item["payload"] = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    condition = {"ConditionExpression": "attribute_not_exists(jobId)"}
    if previous_version is not None:
        condition = {"ConditionExpression": "#rev = :previous",
                     "ExpressionAttributeNames": {"#rev": "version"},
                     "ExpressionAttributeValues": {":previous": previous_version}}
    try:
        jobs.put_item(Item=item, **condition)
    except jobs.meta.client.exceptions.ConditionalCheckFailedException:
        raise VersionConflict from None


def ids(user_id, limit):
    jobs = table()
    paginator = jobs.meta.client.get_paginator("query")
    for page in paginator.paginate(
        TableName=jobs.name, ConsistentRead=True,
        KeyConditionExpression="userId = :scope", ExpressionAttributeValues={":scope": user_id},
        ProjectionExpression="jobId", PaginationConfig={"MaxItems": limit, "PageSize": min(500, limit)},
    ):
        for item in page.get("Items", []):
            yield item["jobId"]


def delete(user_id, job_id, version):
    jobs = table()
    try:
        jobs.delete_item(
            Key={"userId": user_id, "jobId": job_id},
            ConditionExpression="attribute_not_exists(jobId) OR #rev = :previous",
            ExpressionAttributeNames={"#rev": "version"},
            ExpressionAttributeValues={":previous": version},
        )
    except jobs.meta.client.exceptions.ConditionalCheckFailedException:
        raise VersionConflict from None
