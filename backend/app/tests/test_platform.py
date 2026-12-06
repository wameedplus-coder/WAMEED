from datetime import datetime,date
import io,zipfile
import xml.etree.ElementTree as ET
import pytest
from app.models.real_estate import Property,Contract,Tenant,RentPayment,PropertyExpense
from app.models.operations import Unit, MaintenanceRequest
from app.models.user import User, RolePolicy
from app.tests.test_saas import make,headers
from app.services.financials import dues_for,outstanding,revenue,month_add

@pytest.fixture
def estate(client,db,monkeypatch):
    from app.services import financials
    from app.routers import operations
    monkeypatch.setattr(financials,'today',lambda:date(2026,1,15))
    monkeypatch.setattr(operations,'today',lambda:date(2026,1,15))
    owner=make(db,'owner');other=make(db,'other')
    p=Property(name='عمارة وميض',property_type='apartment',total_units=2,customer_account_id=owner.customer_account_id)
    db.add(p);db.flush()
    t=Tenant(name='سعد',phone='+966512345678',email='tenant@example.com',property_id=p.id,contract_start_date=datetime(2026,1,1),contract_end_date=datetime(2026,12,31),customer_account_id=owner.customer_account_id)
    db.add(t);db.flush()
    c=Contract(property_id=p.id,tenant_id=t.id,start_date=datetime(2026,1,1),end_date=datetime(2026,12,31),monthly_rent=3100,customer_account_id=owner.customer_account_id)
    db.add(c);db.flush()
    db.add_all([RentPayment(contract_id=c.id,amount=1000,paid_at=datetime(2026,1,10),customer_account_id=owner.customer_account_id),PropertyExpense(property_id=p.id,amount=200,category='صيانة',spent_at=datetime(2026,1,12),customer_account_id=owner.customer_account_id)])
    db.commit()
    return owner,p,t,c,headers(client,'owner'),headers(client,'other')

def test_finance_period_accrual_fifo_and_export(client,db,estate):
    _,p,t,c,h,other=estate
    query='preset=custom&start=2026-01-01&end=2026-01-31'
    result=client.get('/api/real-estate/dashboard/analytics?'+query,headers=h)
    assert result.status_code==200,result.text
    total=result.json()['totals'];assert total=={'revenue':3100,'collections':1000,'expenses':200,'net_income':2900,'cash_net':800}
    due=client.get(f'/api/real-estate/contracts/{c.id}/overview',headers=h).json()['dues']
    assert due[0]['outstanding']==2100 and due[0]['overdue']
    alerts=client.get('/api/real-estate/dashboard/alerts',headers=h).json()
    assert alerts['counts']['overdue']==1
    assert client.get('/api/real-estate/dashboard/alerts',headers=other).json()['items']==[]
    report=client.get('/api/real-estate/reports/data?kind=overdue&'+query,headers=h).json()
    assert report['total']==2100
    response=client.get('/api/real-estate/reports/export.xlsx?kind=monthly&'+query,headers=h)
    assert response.status_code==200
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        xml=archive.read('xl/worksheets/sheet1.xml').decode()
        assert '3100' in xml and 'WAMEED' not in xml
    assert client.get('/api/real-estate/reports/data?'+query+f'&property_id={p.id}',headers=other).status_code==404
    assert client.get('/api/real-estate/dashboard/analytics?preset=custom&start=2026-02-01&end=2026-01-01',headers=h).status_code==422

def test_unit_links_and_cross_account_protection(client,db,estate):
    _,p,t,c,h,other=estate
    r=client.post(f'/api/real-estate/properties/{p.id}/units',headers=h,json={'number':'A-101'})
    assert r.status_code==201,r.text
    uid=r.json()['id']
    assert client.put(f'/api/real-estate/contracts/{c.id}/unit',headers=h,json={'unit_id':uid}).status_code==200
    detail=client.get(f'/api/real-estate/units/{uid}',headers=h).json()
    assert detail['status']=='occupied' and detail['tenant_id']==t.id
    for path in (f'properties/{p.id}/overview',f'units/{uid}',f'tenants/{t.id}/overview',f'contracts/{c.id}/overview'):
        assert client.get('/api/real-estate/'+path,headers=other).status_code==404
    assert client.get('/api/real-estate/search?q=A-101',headers=other).json()['items']==[]
    hits=client.get('/api/real-estate/search?q=سعد',headers=h).json()['items']
    assert any(x['type']=='Tenant' for x in hits)
    hits=client.get('/api/real-estate/search?q=512345',headers=h).json()['items'];assert len(hits)==1
    assert client.put(f'/api/real-estate/units/{uid}',headers=h,json={'number':'A-101','status':'maintenance'}).status_code==409

def test_bulk_units_and_portfolio_summaries_are_scoped(client,db,estate):
    _,p,t,c,h,other=estate
    c.start_date=datetime(2026,1,14);c.end_date=datetime(2026,2,14)
    result=client.post(f'/api/real-estate/properties/{p.id}/units/bulk',headers=h,json={'units':[
        {'number':'01-001','floor':'1','status':'available'},
        {'number':'01-002','floor':'1','status':'maintenance'},
    ]})
    assert result.status_code==201,result.text
    assert result.json()['created']==2
    first,second=db.query(Unit).filter(Unit.property_id==p.id).order_by(Unit.number).all()
    c.unit_id=first.id;db.commit()
    summaries=client.get('/api/real-estate/property-unit-summaries',headers=h)
    assert summaries.status_code==200
    row=next(item for item in summaries.json() if item['property_id']==p.id)
    assert row=={'property_id':p.id,'total':2,'occupied':1,'available':0,'maintenance':1}
    floors=client.get(f'/api/real-estate/properties/{p.id}/unit-floors',headers=h)
    assert floors.status_code==200,floors.text
    assert floors.json()['floors']==[{'floor':'1','total':2,'occupied':1,'available':0,'maintenance':1}]
    assert client.get(f'/api/real-estate/units/page?skip=0&limit=50&property_id={p.id}&floor=1',headers=h).json()['total']==2
    assert client.get(f'/api/real-estate/units/page?skip=0&limit=50&property_id={p.id}&floor=2',headers=h).json()['total']==0
    assert client.get('/api/real-estate/property-unit-summaries',headers=other).json()==[]
    assert client.get(f'/api/real-estate/properties/{p.id}/unit-floors',headers=other).status_code==404
    duplicate=client.post(f'/api/real-estate/properties/{p.id}/units/bulk',headers=h,json={'units':[{'number':'01-003'},{'number':'01-003'}]})
    assert duplicate.status_code==409
    assert client.get('/api/real-estate/units/page?skip=0&limit=50&property_id='+str(p.id),headers=h).json()['total']==2
    oversized=client.post(f'/api/real-estate/properties/{p.id}/units/bulk',headers=h,json={'units':[{'number':f'U{i}'} for i in range(2001)]})
    assert oversized.status_code==422

def test_property_setup_creates_a_100_floor_building_in_one_flow(client,db,estate):
    _,_,_,_,h,_=estate
    units=[{'number':f'{floor:02d}-{number:03d}','floor':str(floor),'status':'available'} for floor in range(1,101) for number in range(1,31)]
    response=client.post('/api/real-estate/property-setup',headers=h,json={'property':{
        'name':'Tower 100 floors','property_type':'apartment','floor':100,'total_units':len(units),'monthly_rent':0,
    },'units':units})
    assert response.status_code==201,response.text
    assert response.json()['units_created']==3000
    floors=client.get(f"/api/real-estate/properties/{response.json()['id']}/unit-floors",headers=h)
    assert floors.status_code==200
    assert len(floors.json()['floors'])==100
    assert sum(row['total'] for row in floors.json()['floors'])==3000
    duplicate=client.post('/api/real-estate/property-setup',headers=h,json={'property':{
        'name':'Duplicate floor tower','property_type':'apartment','floor':2,'total_units':2,
    },'units':[{'number':'same'},{'number':'same'}]})
    assert duplicate.status_code==409

def test_maintenance_archive_restore_and_private_files(client,db,estate):
    _,p,t,c,h,other=estate
    response=client.post('/api/real-estate/maintenance',headers=h,json={'property_id':p.id,'title':'إصلاح تسرب','due_date':'2026-01-16T12:00:00'})
    assert response.status_code==201,response.text
    mid=response.json()['id']
    uploaded=client.post(f'/api/real-estate/files/maintenance/{mid}',headers=h,files={'file':('فاتورة.pdf',b'%PDF-1.7\nexample','application/pdf')})
    assert uploaded.status_code==201,uploaded.text
    fid=uploaded.json()['id']
    assert client.get(f'/api/real-estate/files/{fid}',headers=other).status_code==404
    assert client.get(f'/api/real-estate/files/{fid}',headers=h).content.startswith(b'%PDF-')
    assert client.post(f'/api/real-estate/files/maintenance/{mid}',headers=h,files={'file':('hack.svg',b'<svg/>','image/svg+xml')}).status_code==422
    assert client.delete(f'/api/real-estate/maintenance/{mid}',headers=h).status_code==204
    assert client.get('/api/real-estate/maintenance',headers=h).json()==[]
    assert client.post(f'/api/real-estate/maintenance/{mid}/restore',headers=other).status_code==404
    assert client.post(f'/api/real-estate/maintenance/{mid}/restore',headers=h).status_code==200
    assert len(client.get('/api/real-estate/maintenance',headers=h).json())==1

def test_restricted_role_does_not_leak_through_search_reports(client,db,estate):
    _,p,t,c,h,other=estate
    db.add(RolePolicy(role='admin',permissions=['properties:read','properties:create']))
    db.commit()
    assert client.get('/api/real-estate/search?q=سعد',headers=h).json()['items']==[]
    assert client.get('/api/real-estate/dashboard/analytics',headers=h).status_code==403
    assert client.get('/api/real-estate/reports/data?kind=collections',headers=h).status_code==403
    assert client.post('/api/real-estate/maintenance',headers=h,json={'property_id':p.id,'title':'صيانة'}).status_code==403
    assert client.post('/api/real-estate/properties',headers=h,json={'name':'عقار جديد','property_type':'apartment'}).status_code==201
    assert client.put(f'/api/real-estate/properties/{p.id}',headers=h,json={'name':'تعديل ممنوع'}).status_code==403

def test_calendar_end_month_and_partial_final_period():
    assert month_add(date(2024,1,31),1)==date(2024,2,29)
    c=Contract(id=1,property_id=1,tenant_id=1,start_date=datetime(2024,1,31),end_date=datetime(2024,3,15),monthly_rent=2900)
    from app.models.real_estate import ContractStatus
    c.status=ContractStatus.ACTIVE
    dues=dues_for(c)
    assert [d['date'] for d in dues]==[date(2024,1,31),date(2024,2,29)]
    assert dues[0]['amount']==2900
    assert float(revenue(c,date(2024,2,1),date(2024,2,29)))==2900

def test_duplicate_units_nonfinite_amounts_and_body_limits(client,db,estate):
    _,p,t,c,h,other=estate
    path=f'/api/real-estate/properties/{p.id}/units'
    assert client.post(path,headers=h,json={'number':'101'}).status_code==201
    assert client.post(path,headers=h,json={'number':'101'}).status_code==409
    assert client.post(path,headers=h,json={'number':'  '}).status_code==422
    response=client.post('/api/real-estate/expenses',headers={**h,'Content-Type':'application/json'},content=f'{{"property_id":{p.id},"amount":NaN,"category":"test","spent_at":"2026-01-10T12:00:00"}}')
    assert response.status_code==422
    response=client.post('/api/real-estate/maintenance',headers={**h,'Content-Length':str(7*1024*1024)},content=b'{}')
    assert response.status_code==413
    assert client.get('/api/health').headers['x-content-type-options']=='nosniff'

def test_renewal_preserves_old_contract_and_blocks_overlaps(client,db,estate):
    _,p,t,c,h,other=estate
    payload={'start_date':'2027-01-01','end_date':'2027-12-31','monthly_rent':3300}
    response=client.post(f'/api/real-estate/contracts/{c.id}/renew',headers=h,json=payload)
    assert response.status_code==201,response.text
    assert db.get(Contract,c.id).monthly_rent==3100
    assert db.query(Contract).count()==2
    assert client.post(f'/api/real-estate/contracts/{c.id}/renew',headers=h,json=payload).status_code==409
    assert client.post(f'/api/real-estate/contracts/{c.id}/renew',headers=other,json=payload).status_code==404

def test_summary_never_counts_future_collections(client,db,estate):
    from app.routers import real_estate
    _,p,t,c,h,other=estate
    db.add(RentPayment(contract_id=c.id,amount=999,paid_at=datetime(2099,1,1),customer_account_id=c.customer_account_id))
    db.commit()
    summary=client.get('/api/real-estate/dashboard/summary',headers=h).json()
    assert summary['collected_this_month']!=999

def test_dashboard_summary_does_not_double_count_occupied_maintenance_unit(client,db,estate):
    _,p,t,c,h,other=estate
    unit=Unit(property_id=p.id,number='maintenance-occupied',status='maintenance',customer_account_id=c.customer_account_id)
    db.add(unit);db.flush();c.unit_id=unit.id;db.commit()

    summary=client.get('/api/real-estate/dashboard/summary',headers=h).json()
    assert summary['units']==1
    assert summary['occupied_units']==1
    assert summary['maintenance_units']==0
    assert summary['vacant_units']==0

    units=client.get('/api/real-estate/units/page?skip=0&limit=20',headers=h).json()
    assert units['counts']=={
        'total':summary['units'],
        'occupied':summary['occupied_units'],
        'available':summary['vacant_units'],
        'maintenance':summary['maintenance_units'],
    }


def test_unit_status_does_not_disclose_tenant_without_permission(client,db,estate):
    _,p,t,c,h,other=estate
    u=Unit(property_id=p.id,number='102',customer_account_id=c.customer_account_id)
    db.add(u);db.flush();c.unit_id=u.id;db.add(RolePolicy(role='admin',permissions=['properties:read']));db.commit()
    result=client.get(f'/api/real-estate/units/{u.id}',headers=h)
    assert result.status_code==200
    assert result.json()['tenant'] is None and result.json()['tenant_id'] is None
    assert result.json()['contracts']==[]
    assert client.get('/api/real-estate/dashboard/summary',headers=h).status_code==403

def test_auth_rate_limits_hide_inputs_and_reject_oversized_passwords(client,db):
    from app.models.operations import AuthAttempt
    for _ in range(20):
        assert client.post('/api/auth/login',json={'email':'absent@example.com','password':'wrong'}).status_code==401
    assert client.post('/api/auth/login',json={'email':'absent@example.com','password':'wrong'}).status_code==429
    attempt=db.query(AuthAttempt).first()
    assert attempt.identity_hash!='absent@example.com' and '@' not in attempt.identity_hash
    r=client.post('/api/auth/login',json={'email':'different@example.com','password':'x'*1000})
    assert r.status_code==422 and 'x'*1000 not in r.text

def test_export_cells_are_literal_and_valid_xml():
    from app.services.exports import xlsx
    import xml.etree.ElementTree as ET
    value='=HYPERLINK("https://example.invalid","click")'
    with zipfile.ZipFile(io.BytesIO(xlsx(['وصف'],[[value],['نص <خاص> & آمن']]))) as archive:
        sheet=ET.fromstring(archive.read('xl/worksheets/sheet1.xml'))
        ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
        assert not sheet.findall('.//m:f',ns)
        assert value in [t.text for t in sheet.findall('.//m:t',ns)]

def test_global_search_includes_collections_without_cross_account_leaks(client,db,estate):
    _,p,t,c,h,other=estate
    payment=db.query(RentPayment).filter(RentPayment.contract_id==c.id).first()
    payment.transaction_code='WAMEED-COLLECT-7788'
    db.commit()

    response=client.get('/api/real-estate/search?q=WAMEED-COLLECT-7788',headers=h)
    assert response.status_code==200,response.text
    matches=[row for row in response.json()['items'] if row['type']=='Payment']
    assert len(matches)==1
    assert matches[0]['id']==payment.id
    assert matches[0]['href']==f'/payments?contract_id={c.id}'

    private=client.get('/api/real-estate/search?q=WAMEED-COLLECT-7788',headers=other)
    assert private.status_code==200
    assert not any(row['type']=='Payment' for row in private.json()['items'])


def test_nine_floor_building_with_large_ledger(client, db, monkeypatch):
    """Exercise account creation, unit paging, alerts, and reports at building scale."""
    import time
    from app.services import financials
    from app.routers import operations

    monkeypatch.setattr(financials, 'today', lambda: date(2026, 1, 15))
    monkeypatch.setattr(operations, 'today', lambda: date(2026, 1, 15))

    registered = client.post('/api/auth/register', json={
        'email': 'scaleowner@example.com',
        'username': 'scaleowner',
        'password': 'Test-password-123',
    })
    assert registered.status_code == 201, registered.text
    owner = db.query(User).filter_by(username='scaleowner').one()
    h = headers(client, 'scaleowner')

    property_response = client.post('/api/real-estate/properties', headers=h, json={
        'name': 'Scale test · 9 floors',
        'property_type': 'apartment',
        'total_units': 900,
        'monthly_rent': 2000,
    })
    assert property_response.status_code == 201, property_response.text
    property_id = property_response.json()['id']

    units = []
    for index in range(900):
        floor = index // 100 + 1
        units.append(Unit(
            customer_account_id=owner.customer_account_id,
            property_id=property_id,
            number=f'{floor}-{index % 100 + 1:03d}',
            floor=str(floor),
            status='available',
        ))
    db.add_all(units)
    db.flush()

    tenants = [Tenant(
        customer_account_id=owner.customer_account_id,
        property_id=property_id,
        name=f'Synthetic tenant {index + 1}',
        email=f'scale-tenant-{index + 1}@example.invalid',
        monthly_rent=2000,
    ) for index in range(900)]
    db.add_all(tenants)
    db.flush()

    contracts = [Contract(
        customer_account_id=owner.customer_account_id,
        property_id=property_id,
        tenant_id=tenants[index].id,
        unit_id=units[index].id,
        start_date=datetime(2025, 1, 1),
        end_date=datetime(2026, 12, 31),
        monthly_rent=2000,
    ) for index in range(900)]
    db.add_all(contracts)
    db.flush()

    payments = [RentPayment(
        customer_account_id=owner.customer_account_id,
        contract_id=contracts[index].id,
        amount=2000,
        paid_at=datetime(2025, month, 10),
        transaction_code=f'SCALE-{index + 1}-{month}',
    ) for index in range(900) for month in range(1, 13)]
    db.add_all(payments)
    db.commit()

    started = time.perf_counter()
    first_page = client.get(
        f'/api/real-estate/units/page?skip=0&limit=100&property_id={property_id}',
        headers=h,
    )
    page_seconds = time.perf_counter() - started
    assert first_page.status_code == 200, first_page.text
    assert len(first_page.json()['items']) == 100
    assert first_page.json()['total'] == 900
    assert first_page.json()['counts']['total'] == 900

    started = time.perf_counter()
    alert_response = client.get('/api/real-estate/dashboard/alerts', headers=h)
    alert_seconds = time.perf_counter() - started
    assert alert_response.status_code == 200, alert_response.text
    assert sum(
        item['property_id'] == property_id and item['type'] == 'overdue'
        for item in alert_response.json()['items']
    ) == 900

    started = time.perf_counter()
    report = client.get(
        '/api/real-estate/reports/data?kind=overdue&preset=custom'
        f'&start=2026-01-01&end=2026-01-31&property_id={property_id}',
        headers=h,
    )
    report_seconds = time.perf_counter() - started
    assert report.status_code == 200, report.text
    assert report.json()['count'] == 900

    print(
        f'900 units / 9 floors / 900 contracts / 10,800 payments; '
        f'page={page_seconds:.3f}s alerts={alert_seconds:.3f}s '
        f'report={report_seconds:.3f}s'
    )


def test_dates_normalize_to_utc_and_numeric_arabic_search(client,db,estate):
    _,p,t,c,h,other=estate
    response=client.post('/api/real-estate/payments',headers=h,json={'contract_id':c.id,'amount':50,'paid_at':'2026-02-01T00:30:00+03:00'})
    assert response.status_code==201,response.text
    payment=db.query(RentPayment).order_by(RentPayment.id.desc()).first()
    assert payment.paid_at==datetime(2026,1,31,21,30)
    response=client.get(f'/api/real-estate/search?q={str(c.id).translate(str.maketrans("0123456789","٠١٢٣٤٥٦٧٨٩"))}',headers=h)
    assert response.status_code==200
    assert any(row['type']=='Contract' and row['id']==c.id for row in response.json()['items'])

def test_excel_language_changes_headers_and_layout_not_customer_records(client,db,estate):
    _,p,t,c,h,other=estate
    query='kind=monthly&preset=custom&start=2026-01-01&end=2026-01-31'
    english=client.get('/api/real-estate/reports/export.xlsx?'+query+'&language=en',headers=h)
    arabic=client.get('/api/real-estate/reports/export.xlsx?'+query+'&language=ar',headers=h)
    assert english.status_code==arabic.status_code==200
    with zipfile.ZipFile(io.BytesIO(english.content)) as z:en=z.read('xl/worksheets/sheet1.xml').decode()
    with zipfile.ZipFile(io.BytesIO(arabic.content)) as z:ar=z.read('xl/worksheets/sheet1.xml').decode()
    assert 'Contractual revenue' in en and 'الإيراد التعاقدي' in ar
    assert 'rightToLeft="0"' in en and 'rightToLeft="1"' in ar
    assert '3100' in en and '3100' in ar
    assert db.get(Tenant,t.id).name=='سعد'
    assert client.get('/api/real-estate/reports/export.xlsx?'+query+'&language=unknown',headers=h).status_code==422


def test_dashboard_counts_occupied_units_from_live_linked_contracts(client, db, estate):
    owner, prop, tenant, contract, auth, _ = estate
    prop.occupied_units = 99  # Legacy count must not override real unit links.
    occupied = Unit(property_id=prop.id, number="LIVE", customer_account_id=owner.customer_account_id)
    future = Unit(property_id=prop.id, number="FUTURE", customer_account_id=owner.customer_account_id)
    db.add_all([occupied, future]); db.flush()
    contract.unit_id = occupied.id
    db.add(Contract(property_id=prop.id, tenant_id=tenant.id, unit_id=future.id,
        start_date=datetime(2099, 1, 1), end_date=datetime(2099, 12, 31),
        monthly_rent=4000, customer_account_id=owner.customer_account_id))
    db.commit()
    result = client.get('/api/real-estate/dashboard/summary', headers=auth)
    assert result.status_code == 200
    assert result.json()['occupied_units'] == 1


def test_maintenance_permanent_delete_is_archived_only_and_scoped(client,db,estate):
    from app.models.operations import MaintenanceRequest, Attachment

    _,p,t,c,h,other=estate

    first=client.post('/api/real-estate/maintenance',headers=h,json={
        'property_id':p.id,'title':'طلب سيتم حذفه'
    })
    second=client.post('/api/real-estate/maintenance',headers=h,json={
        'property_id':p.id,'title':'طلب يجب أن يبقى'
    })
    assert first.status_code==second.status_code==201
    first_id=first.json()['id']
    second_id=second.json()['id']

    first_file=client.post(
        f'/api/real-estate/files/maintenance/{first_id}',
        headers=h,
        files={'file':('first.pdf',b'%PDF-1.7 first','application/pdf')}
    )
    second_file=client.post(
        f'/api/real-estate/files/maintenance/{second_id}',
        headers=h,
        files={'file':('second.pdf',b'%PDF-1.7 second','application/pdf')}
    )
    assert first_file.status_code==second_file.status_code==201
    first_file_id=first_file.json()['id']
    second_file_id=second_file.json()['id']

    # Active records cannot be permanently deleted.
    active_delete=client.delete(
        f'/api/real-estate/maintenance/{first_id}/permanent',headers=h
    )
    assert active_delete.status_code==409
    assert db.get(MaintenanceRequest,first_id) is not None

    # Only archived records appear in the archive listing.
    assert client.get(
        '/api/real-estate/maintenance?archived=true',headers=h
    ).json()==[]

    assert client.delete(
        f'/api/real-estate/maintenance/{first_id}',headers=h
    ).status_code==204

    archived=client.get(
        '/api/real-estate/maintenance?archived=true',headers=h
    )
    assert archived.status_code==200
    assert [item['id'] for item in archived.json()]==[first_id]

    # Another account cannot permanently delete this record.
    assert client.delete(
        f'/api/real-estate/maintenance/{first_id}/permanent',headers=other
    ).status_code==404

    # Permanent deletion removes only this record and its own attachments.
    deleted=client.delete(
        f'/api/real-estate/maintenance/{first_id}/permanent',headers=h
    )
    assert deleted.status_code==204
    assert db.get(MaintenanceRequest,first_id) is None
    assert db.query(Attachment).filter(Attachment.id==first_file_id).first() is None
    assert db.get(MaintenanceRequest,second_id) is not None
    assert db.query(Attachment).filter(Attachment.id==second_file_id).first() is not None

    assert client.get(
        '/api/real-estate/maintenance?archived=true',headers=h
    ).json()==[]
    assert client.post(
        f'/api/real-estate/maintenance/{first_id}/restore',headers=h
    ).status_code==404


def test_maintenance_permissions_are_separate_from_expenses(client,db,estate):
    owner,p,t,c,h,other=estate

    policy=db.get(RolePolicy,'admin')
    permissions=[
        'properties:read',
        'maintenance:read',
        'maintenance:create',
        'maintenance:update',
        'maintenance:archive',
    ]
    if policy:
        policy.permissions=permissions
    else:
        db.add(RolePolicy(role='admin',permissions=permissions))
    db.commit()

    effective=client.get('/api/real-estate/permissions',headers=h)
    assert effective.status_code==200
    assert effective.json()['maintenance']['read'] is True
    assert effective.json()['maintenance']['create'] is True
    assert effective.json()['maintenance']['update'] is True
    assert effective.json()['maintenance']['archive'] is True
    assert effective.json()['maintenance']['delete'] is False
    assert effective.json()['expenses']['read'] is False

    created=client.post(
        '/api/real-estate/maintenance',
        headers=h,
        json={'property_id':p.id,'title':'اختبار صلاحيات الصيانة'}
    )
    assert created.status_code==201,created.text
    mid=created.json()['id']

    assert client.get(
        '/api/real-estate/maintenance',headers=h
    ).status_code==200

    uploaded=client.post(
        f'/api/real-estate/files/maintenance/{mid}',
        headers=h,
        files={'file':('maintenance.pdf',b'%PDF-1.7 test','application/pdf')}
    )
    assert uploaded.status_code==201,uploaded.text
    file_id=uploaded.json()['id']

    assert client.get(
        f'/api/real-estate/files/maintenance/{mid}/list',headers=h
    ).status_code==200
    assert client.get(
        f'/api/real-estate/files/{file_id}',headers=h
    ).status_code==200

    # الأرشفة والاستعادة مسموحتان دون منح الحذف النهائي.
    assert client.delete(
        f'/api/real-estate/maintenance/{mid}',headers=h
    ).status_code==204

    assert client.post(
        f'/api/real-estate/maintenance/{mid}/restore',headers=h
    ).status_code==200

    assert client.delete(
        f'/api/real-estate/maintenance/{mid}/permanent',headers=h
    ).status_code==403

    # منح الحذف النهائي وحده لا يغني عن أرشفة السجل أولًا.
    policy=db.get(RolePolicy,'admin')
    policy.permissions=permissions+['maintenance:delete']
    db.commit()

    assert client.delete(
        f'/api/real-estate/maintenance/{mid}/permanent',headers=h
    ).status_code==409

    assert client.delete(
        f'/api/real-estate/maintenance/{mid}',headers=h
    ).status_code==204

    assert client.delete(
        f'/api/real-estate/maintenance/{mid}/permanent',headers=h
    ).status_code==204

    # Verify that search and unit details respect independent resource permissions.
    unit = Unit(
        customer_account_id=owner.customer_account_id,
        property_id=p.id,
        number='PERMISSION-UNIT',
    )
    db.add(unit)
    db.flush()

    maintenance = MaintenanceRequest(
        customer_account_id=owner.customer_account_id,
        property_id=p.id,
        unit_id=unit.id,
        title='MAINTENANCE-ONLY-UNIQUE',
        description='Permission regression test',
    )
    expense = PropertyExpense(
        customer_account_id=owner.customer_account_id,
        property_id=p.id,
        unit_id=unit.id,
        amount=55,
        category='EXPENSE-ONLY-UNIQUE',
        spent_at=datetime(2026, 1, 15),
    )
    db.add_all([maintenance, expense])
    db.commit()

    # Maintenance permission must expose maintenance only.
    policy.permissions = ['properties:read', 'maintenance:read']
    db.commit()

    maintenance_search = client.get(
        '/api/real-estate/search?q=MAINTENANCE-ONLY-UNIQUE', headers=h
    ).json()['items']
    assert any(row['type'] == 'Maintenance' for row in maintenance_search)

    expense_search = client.get(
        '/api/real-estate/search?q=EXPENSE-ONLY-UNIQUE', headers=h
    ).json()['items']
    assert not any(row['type'] == 'Expense' for row in expense_search)

    detail = client.get(f'/api/real-estate/units/{unit.id}', headers=h)
    assert detail.status_code == 200, detail.text
    assert len(detail.json()['maintenance']) == 1
    assert detail.json()['expenses'] == []

    # Expenses permission must expose expenses only.
    policy.permissions = ['properties:read', 'expenses:read']
    db.commit()

    maintenance_search = client.get(
        '/api/real-estate/search?q=MAINTENANCE-ONLY-UNIQUE', headers=h
    ).json()['items']
    assert not any(row['type'] == 'Maintenance' for row in maintenance_search)

    expense_search = client.get(
        '/api/real-estate/search?q=EXPENSE-ONLY-UNIQUE', headers=h
    ).json()['items']
    assert any(row['type'] == 'Expense' for row in expense_search)

    detail = client.get(f'/api/real-estate/units/{unit.id}', headers=h)
    assert detail.status_code == 200, detail.text
    assert detail.json()['maintenance'] == []
    assert len(detail.json()['expenses']) == 1


def test_units_page_pagination_and_occupancy_counts(client,db,estate):
    from app.models.real_estate import ContractStatus

    _,p,t,c,h,other=estate

    units = [
        Unit(property_id=p.id,number='101',status='available',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='102',status='available',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='103',status='maintenance',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='104',status='available',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='105',status='available',customer_account_id=c.customer_account_id),
    ]
    db.add_all(units)
    db.flush()

    # العقد الحالي يجعل الوحدة الأولى مشغولة.
    c.unit_id=units[0].id

    # العقد المستقبلي لا يجب أن يجعل الوحدة مشغولة الآن.
    future_contract=Contract(
        property_id=p.id,
        tenant_id=t.id,
        unit_id=units[3].id,
        start_date=datetime(2026,2,1),
        end_date=datetime(2026,12,31),
        monthly_rent=3200,
        status=ContractStatus.ACTIVE,
        customer_account_id=c.customer_account_id,
    )
    db.add(future_contract)
    db.commit()

    path='/api/real-estate/units/page'

    first=client.get(path+'?skip=0&limit=2',headers=h)
    assert first.status_code==200,first.text
    data=first.json()

    assert data['total']==5
    assert data['skip']==0 and data['limit']==2
    assert len(data['items'])==2
    assert data['counts']=={
        'total':5,
        'occupied':1,
        'available':3,
        'maintenance':1,
    }

    second=client.get(path+'?skip=2&limit=2',headers=h)
    assert second.status_code==200,second.text
    assert len(second.json()['items'])==2

    third=client.get(path+'?skip=4&limit=2',headers=h)
    assert third.status_code==200,third.text
    assert len(third.json()['items'])==1

    all_ids=[
        item['id']
        for page in (data,second.json(),third.json())
        for item in page['items']
    ]
    assert len(all_ids)==5
    assert len(set(all_ids))==5

    occupied=client.get(path+'?status=occupied',headers=h)
    assert occupied.status_code==200,occupied.text
    assert occupied.json()['total']==1
    assert occupied.json()['items'][0]['number']=='101'
    assert occupied.json()['items'][0]['status']=='occupied'

    available=client.get(path+'?status=available',headers=h)
    assert available.status_code==200,available.text
    assert available.json()['total']==3

    maintenance=client.get(path+'?status=maintenance',headers=h)
    assert maintenance.status_code==200,maintenance.text
    assert maintenance.json()['total']==1
    assert maintenance.json()['items'][0]['number']=='103'


def test_units_page_search_filters_and_account_isolation(client,db,estate):
    _,p,t,c,h,other=estate

    db.add_all([
        Unit(property_id=p.id,number='201',floor='2',status='available',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='202',floor='3',status='maintenance',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='203',floor='4',status='available',customer_account_id=c.customer_account_id),
    ])
    db.commit()

    path='/api/real-estate/units/page'

    by_number=client.get(path+'?q=202',headers=h)
    assert by_number.status_code==200,by_number.text
    assert by_number.json()['total']==1
    assert by_number.json()['items'][0]['number']=='202'

    by_property=client.get(path+'?q=عمارة وميض',headers=h)
    assert by_property.status_code==200,by_property.text
    assert by_property.json()['total']==3

    by_property_id=client.get(path+f'?property_id={p.id}',headers=h)
    assert by_property_id.status_code==200,by_property_id.text
    assert by_property_id.json()['total']==3

    by_status=client.get(path+f'?property_id={p.id}&status=maintenance',headers=h)
    assert by_status.status_code==200,by_status.text
    assert by_status.json()['total']==1

    isolated=client.get(path,headers=other)
    assert isolated.status_code==200,isolated.text
    assert isolated.json()['items']==[]
    assert isolated.json()['total']==0
    assert isolated.json()['counts']['total']==0

    invalid=client.get(path+'?status=unknown',headers=h)
    assert invalid.status_code==422


def test_property_overview_aggregates_units_and_archived_unit_pagination(client,db,estate):
    _,p,t,c,h,other=estate

    units = [
        Unit(property_id=p.id,number='P-101',status='available',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='P-102',status='available',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='P-103',status='maintenance',customer_account_id=c.customer_account_id),
        Unit(property_id=p.id,number='P-104',status='available',customer_account_id=c.customer_account_id),
    ]
    db.add_all(units)
    db.flush()

    # عقد fixture الحالي يجعل الوحدة الأولى مشغولة.
    c.unit_id=units[0].id

    # الوحدة الرابعة مؤرشفة ولا تدخل في أعداد الوحدات النشطة.
    units[3].archived_at=datetime(2026,1,10)
    db.commit()

    overview=client.get(
        f'/api/real-estate/properties/{p.id}/overview',
        headers=h,
    )
    assert overview.status_code==200,overview.text
    data=overview.json()

    assert 'units' not in data
    assert data['active_units_count']==3
    assert data['unit_counts']=={
        'total':3,
        'occupied':1,
        'available':1,
        'maintenance':1,
        'archived':1,
    }

    path='/api/real-estate/units/page'

    active=client.get(path+f'?property_id={p.id}&limit=50',headers=h)
    assert active.status_code==200,active.text
    assert active.json()['total']==3
    assert {item['number'] for item in active.json()['items']}=={
        'P-101','P-102','P-103'
    }

    archived=client.get(
        path+f'?property_id={p.id}&archived_only=true',
        headers=h,
    )
    assert archived.status_code==200,archived.text
    assert archived.json()['total']==1
    assert [item['number'] for item in archived.json()['items']]==['P-104']
    assert archived.json()['items'][0]['archived_at'] is not None

    isolated=client.get(
        path+f'?property_id={p.id}&archived_only=true',
        headers=other,
    )
    assert isolated.status_code==200,isolated.text
    assert isolated.json()['items']==[]
    assert isolated.json()['total']==0

    invalid=client.get(
        path+'?archived_only=true&status=available',
        headers=h,
    )
    assert invalid.status_code==422


def test_reports_return_and_export_more_than_100_rows(client, db, estate):
    _, p, t, c, h, _ = estate

    payments = [
        RentPayment(
            contract_id=c.id,
            amount=amount,
            paid_at=datetime(2026, 1, 10),
            customer_account_id=p.customer_account_id,
        )
        for amount in range(1, 102)
    ]
    db.add_all(payments)
    db.commit()

    query = "kind=collections&preset=custom&start=2026-01-01&end=2026-01-31"

    response = client.get(
        "/api/real-estate/reports/data?" + query,
        headers=h,
    )
    assert response.status_code == 200, response.text

    result = response.json()
    assert result["count"] == 102
    assert len(result["rows"]) == 102
    assert len({row["id"] for row in result["rows"]}) == 102

    excel = client.get(
        "/api/real-estate/reports/export.xlsx?" + query,
        headers=h,
    )
    assert excel.status_code == 200, excel.text

    with zipfile.ZipFile(io.BytesIO(excel.content)) as archive:
        xml = ET.fromstring(archive.read("xl/worksheets/sheet1.xml"))

    namespace = {"x": "http://schemas.openxmlformats.org/spreadsheetml/2006/main"}
    exported_rows = xml.findall(".//x:sheetData/x:row", namespace)

    # صف العناوين + 102 سجل.
    assert len(exported_rows) == 103
