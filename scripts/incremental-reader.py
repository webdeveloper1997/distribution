#!/usr/bin/env python3
"""Firestore REST readers for incremental-backup development.

These functions are not attached to the scheduled backup. A complete and
secure change journal is a prerequisite for their use in production.
"""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location('incremental_format', Path(__file__).with_name('incremental-format.py'))
incremental_format = importlib.util.module_from_spec(spec)
spec.loader.exec_module(incremental_format)


def journal_query(previous_time, read_time):
    return {'readTime': read_time, 'structuredQuery': {
        'from': [{'collectionId': 'backupJournal'}],
        'where': {'compositeFilter': {'op': 'AND', 'filters': [
            {'fieldFilter': {'field': {'fieldPath': 'committedAt'}, 'op': 'GREATER_THAN', 'value': {'timestampValue': previous_time}}},
            {'fieldFilter': {'field': {'fieldPath': 'committedAt'}, 'op': 'LESS_THAN_OR_EQUAL', 'value': {'timestampValue': read_time}}},
        ]}},
        'orderBy': [{'field': {'fieldPath': 'committedAt'}, 'direction': 'ASCENDING'},
                    {'field': {'fieldPath': '__name__'}, 'direction': 'ASCENDING'}],
    }}


def read_journal(request, project, previous_time, read_time):
    # request.time can precede a transaction's actual updateTime. A query that
    # filters by request.time can omit a write spanning the last checkpoint.
    raise RuntimeError('Timestamp-only journal reads are unsafe and disabled')


def read_changed_documents(request, project, paths, read_time):
    result = {}
    for offset in range(0, len(paths), 100):
        chunk = paths[offset:offset + 100]
        response = request(':batchGet', {'documents': chunk, 'readTime': read_time})
        result.update(incremental_format.normalize_batch_results(project, chunk, response, read_time))
    if len(result) != len(paths):
        raise ValueError('Duplicate or incomplete requested paths')
    return result


def read_dirty_markers(request, previous_time, read_time):
    """Read all dirty markers at one snapshot for version comparison.

    A server timestamp is not necessarily the document commit time. Filtering
    by it can omit an in-flight write spanning the checkpoint. The metadata
    updateTime is compared with a previously stored per-marker version instead.
    """
    if incremental_format.stamp(previous_time) >= incremental_format.stamp(read_time):
        raise ValueError('Snapshot time must advance')
    body = {'readTime': read_time, 'structuredQuery': {
        'from': [{'collectionId': 'backupDirty'}],
        'orderBy': [{'field': {'fieldPath': '__name__'}, 'direction': 'ASCENDING'}],
    }}
    rows = request(':runQuery', body)
    return [row['document'] for row in rows if 'document' in row]
