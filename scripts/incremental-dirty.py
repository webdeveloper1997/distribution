#!/usr/bin/env python3
"""Snapshot planner for monotonic per-user dirty path sets.

No production reads, writes, uploads or acknowledgements occur here. Security
rules and complete writer coverage are prerequisites for using this planner.
"""
import importlib.util
from pathlib import Path

spec = importlib.util.spec_from_file_location('incremental_format', Path(__file__).with_name('incremental-format.py'))
fmt = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fmt)


def plan(project, previous_hash, previous_time, read_time, marker_documents, previous_versions, read_paths):
    prefix = 'projects/' + project + '/databases/(default)/documents/'
    paths, versions = set(), {}
    if fmt.stamp(previous_time) >= fmt.stamp(read_time):
        raise ValueError('Snapshot time must advance')
    for name, version in previous_versions.items():
        if (not isinstance(name, str) or not name.startswith(prefix + 'backupDirty/') or not fmt.valid_path(name, project)
                or len(name[len(prefix):].split('/')) != 2 or fmt.stamp(version) > fmt.stamp(previous_time)):
            raise ValueError('Invalid previous marker version')
    for document in marker_documents:
        name = document.get('name', '')
        if not fmt.valid_path(name, project) or not name.startswith(prefix + 'backupDirty/') or len(name[len(prefix):].split('/')) != 2:
            raise ValueError('Invalid dirty marker path')
        if name in versions:
            raise ValueError('Duplicate dirty marker')
        try:
            version = document['updateTime']
            fields = document['fields']
            committed = fields['committedAt']['timestampValue']
            values = fields['paths']['arrayValue']['values']
            if not isinstance(values, list) or not values:
                raise ValueError('Dirty marker has no paths')
            if fmt.stamp(version) > fmt.stamp(read_time) or fmt.stamp(committed) > fmt.stamp(read_time):
                raise ValueError('Invalid marker time')
            old = previous_versions.get(name)
            if old and fmt.stamp(version) < fmt.stamp(old):
                raise ValueError('Dirty marker version moved backwards')
            if not old or version != old:
                for value in values:
                    if 'referenceValue' in value:
                        full_reference = value['referenceValue']
                        if not fmt.valid_path(full_reference, project):
                            raise ValueError('Invalid dirty document reference')
                        relative = full_reference[len(prefix):]
                    else:
                        relative = value['stringValue']
                    if not isinstance(relative, str):
                        raise ValueError('Invalid dirty document path')
                    full = prefix + relative
                    if relative.startswith(('backupDirty/', 'backupActive/', 'backupJournal/')) or not fmt.valid_path(full, project):
                        raise ValueError('Invalid dirty document path')
                    paths.add(full)
        except (KeyError, TypeError) as error:
            raise ValueError('Invalid dirty marker') from error
        versions[name] = version
    if not set(previous_versions).issubset(versions):
        raise ValueError('A previously observed dirty marker is missing')
    requested = sorted(paths)
    found = read_paths(requested, read_time) if requested else {}
    if set(found) != set(requested):
        raise ValueError('Incomplete snapshot response')
    documents, deleted = [], []
    for name in requested:
        value = found[name]
        if value is None:
            deleted.append(name)
        elif value.get('name') == name:
            documents.append(value)
        else:
            raise ValueError('Mismatched snapshot document')
    manifest, payload = fmt.build_increment(project, previous_hash, previous_time, read_time, documents, deleted, versions)
    return manifest, payload, versions
