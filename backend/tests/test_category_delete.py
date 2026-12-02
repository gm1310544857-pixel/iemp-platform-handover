from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.main import create_app
from app.models import BalanceTemplate, ConfigurationPlan, OptimizationRun, ProcessRouteDraft, ProjectVersion
from test_system import get_operation, operation_body, sample, system


def create_category(client):
    response = client.post('/api/categories', json={
        'code': 'DELETE-CATEGORY', 'name': 'Delete category', 'sort_order': 20,
    })
    assert response.status_code == 201
    return response.json()


def deletion(category, **changes):
    return {key: category[key] for key in ('code', 'name', 'sort_order', 'active')} | {'confirmed': True} | changes


def test_category_crud_and_delete_confirmation(system):
    client, _ = system
    before = client.get('/api/categories').json()
    category = create_category(client)
    endpoint = f"/api/categories/{category['id']}"
    updated = client.put(endpoint, json={key: value for key, value in deletion(category, name='Updated', active=False).items() if key != 'confirmed'})
    assert updated.status_code == 200
    assert client.request('DELETE', endpoint, json=deletion(category)).status_code == 409
    category = updated.json()
    assert category in client.get('/api/categories').json()
    assert client.request('DELETE', endpoint, json=deletion(category, confirmed=False)).status_code == 422
    assert client.request('DELETE', endpoint, json={}).status_code == 422
    assert client.request('DELETE', endpoint, json=deletion(category)).status_code == 200
    assert client.get('/api/categories').json() == before
    assert client.request('DELETE', endpoint, json=deletion(category)).status_code == 404


def test_category_with_inactive_operations_cannot_be_deleted(system):
    client, _ = system
    category = create_category(client)
    op = get_operation(client, 'PUMP-LD')
    made = client.post('/api/operations', json=operation_body(op, code='CAT-REFERENCE', category_id=category['id'], active=False))
    assert made.status_code == 201
    response = client.request('DELETE', f"/api/categories/{category['id']}", json=deletion(category))
    assert response.status_code == 409
    assert category in client.get('/api/categories').json()
    assert client.get('/api/operations', params={'q': 'CAT-REFERENCE'}).json()['items'][0] == made.json()


@pytest.mark.parametrize('kind', ['version', 'plan', 'optimization', 'route', 'template', 'qualification', 'template_snapshot'])
def test_category_delete_preserves_saved_references(system, kind):
    client, engine = system
    category = create_category(client)
    project = sample(client)
    reference = {'category': category['code']}
    with Session(engine) as db:
        if kind in {'version', 'qualification', 'template_snapshot'}:
            version = db.scalar(select(ProjectVersion).where(ProjectVersion.project_id == project['id']))
            value = reference if kind == 'version' else ({'qualified_categories': [category['code']]} if kind == 'qualification' else {'templates': {category['code']: 1}})
            version.configuration = {**version.configuration, 'test_reference': value}
        elif kind == 'plan':
            db.add(ConfigurationPlan(name='test', source_project_code='test', source_revision=1, snapshot={'assignments': [reference]}))
        elif kind == 'optimization':
            db.add(OptimizationRun(id=uuid4().hex, project_id=project['id'], source_revision=1,
                                   source_hash='test', snapshot={'assignments': [reference]}, settings={},
                                   status='COMPLETED', output={}, modifier='test'))
        elif kind == 'route':
            db.add(ProcessRouteDraft(id=uuid4().hex, project_id=project['id'], source_revision=1,
                                     definition={}, preview={'assignments': [reference]}, modifier='test'))
        else:
            db.add(BalanceTemplate(category_id=category['id'], rules={'1': {}}, modifier='test'))
        db.commit()
    response = client.request('DELETE', f"/api/categories/{category['id']}", json=deletion(category))
    assert response.status_code == 409, response.text
    assert category in client.get('/api/categories').json()


def test_only_admin_can_delete_category(system):
    client, engine = system
    category = create_category(client)
    with TestClient(create_app(engine, require_login=True), headers={'X-Standard-Time': '1'}) as reader:
        reader.post('/api/auth/login', json={'username': 'reader', 'password': 'TestSecret-421!'})
        assert reader.request('DELETE', f"/api/categories/{category['id']}", json=deletion(category)).status_code == 403
    assert category in client.get('/api/categories').json()
