from datetime import date, datetime, timedelta, time, timezone
from typing import Literal, Optional
from urllib.parse import quote
from pathlib import PurePath
from fastapi import APIRouter, Depends, HTTPException, Query, UploadFile, File, Response
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import func, or_, String, and_, case, exists
from sqlalchemy.exc import IntegrityError
from app.database import get_db
from app.routers.auth import get_current_active_user
from app.models.user import User, AuditLog, AlertReadState
from app.models.real_estate import Property, Tenant, Contract, Meter, MeterReading, RentPayment, PropertyExpense, ContractStatus
from app.models.operations import Unit, MaintenanceRequest, Attachment
from app.permissions import ensure, allowed
from app.services.financials import scope, today, local_day, month_add, period, portfolio, totals, outstanding, payment_totals_by_contract, contract_live, rounded, RIYADH
from app.services.exports import xlsx
from app.locales import label
from app.schemas.real_estate import PropertyCreate

router=APIRouter(prefix='/api/real-estate')
UserDep=Depends(get_current_active_user)
DB=Depends(get_db)
Preset=Literal['6','12','year','custom']

class AlertReadBody(BaseModel):
    alert_id: str = Field(min_length=1, max_length=300)


def get(db,model,id,user):
    row=scope(db,model,user,include_archived=model in (Property,Unit)).filter(model.id==id).first()
    if not row: raise HTTPException(404,'Record not found or access is unavailable.')
    return row

def audit(db,user,action,kind,id):
    db.add(AuditLog(actor_user_id=user.id,customer_account_id=user.customer_account_id,action=action,target_type=kind,target_id=str(id)))

def commit(db):
    try: db.commit()
    except IntegrityError:
        db.rollback();raise HTTPException(409,'Duplicate record or invalid linked data.')

def finance_access(db,user):
    for resource in ('contracts','payments','expenses'):ensure(db,user,resource)

def unit_view(db,u,user):
    contracts=scope(db,Contract,user).filter(Contract.unit_id==u.id).all()
    active=next((c for c in contracts if contract_live(c)),None)
    return {'archived_at':u.archived_at,'id':u.id,'property_id':u.property_id,'number':u.number,'floor':u.floor,'description':u.description,'status':'occupied' if active else u.status,'tenant_id':active.tenant_id if active and allowed(db,user,'tenants') else None,'tenant':active.tenant.name if active and active.tenant and allowed(db,user,'tenants') else None,'contract_id':active.id if active and allowed(db,user,'contracts') else None}

def contract_view(c):
    return {'id':c.id,'property_id':c.property_id,'property_name':c.property.name if c.property else '', 'tenant_id':c.tenant_id,'tenant_name':c.tenant.name if c.tenant else '', 'unit_id':c.unit_id,'start_date':c.start_date,'end_date':c.end_date,'status':'expired' if c.status==ContractStatus.ACTIVE and local_day(c.end_date)<today() else 'upcoming' if c.status==ContractStatus.ACTIVE and local_day(c.start_date)>today() else c.status.value,'monthly_rent':c.monthly_rent,'deposit_amount':c.deposit_amount,'notes':c.notes}

def files(db,user,resource,id):
    return [{'id':a.id,'filename':a.filename,'content_type':a.content_type} for a in scope(db,Attachment,user).filter(Attachment.resource==resource,Attachment.record_id==id).all()]

@router.get('/permissions')
def effective_permissions(db=DB,user=UserDep):
    resources = (
        'properties',
        'units',
        'tenants',
        'contracts',
        'payments',
        'expenses',
        'maintenance',
        'meters',
        'dashboard',
    )
    actions = ('read', 'create', 'update', 'delete', 'archive')
    return {
        resource: {
            action: allowed(db, user, resource, action)
            for action in actions
        }
        for resource in resources
    }


def _recent_activity_data(
    db, user, limit, offset,
    q=None, resource=None, action=None, date_from=None, date_to=None,
):
    if user.customer_account_id is None:
        return [], 0

    resource_map = {
        'properties': 'properties',
        'units': 'units',
        'unit': 'units',
        'tenants': 'tenants',
        'contracts': 'contracts',
        'contract': 'contracts',
        'payments': 'payments',
        'payment': 'payments',
        'expenses': 'expenses',
        'expense': 'expenses',
        'maintenance': 'maintenance',
        'meters': 'meters',
    }

    readable = {
        item for item in set(resource_map.values())
        if allowed(db, user, item, 'read')
    }
    if not readable:
        return [], 0

    allowed_actions = {
        'property.create', 'property.update', 'property.delete',
        'property.archive', 'property.restore',
        'unit.create', 'unit.update', 'unit.delete',
        'unit.archive', 'unit.restore',
        'tenant.create', 'tenant.update', 'tenant.delete',
        'tenant.archive', 'tenant.restore',
        'contract.create', 'contract.unit', 'contract.renew',
        'contract.delete', 'contract.archive', 'contract.restore',
        'payment.create', 'payment.update', 'payment.delete',
        'payment.archive', 'payment.restore',
        'expense.create', 'expense.update', 'expense.delete',
        'expense.archive', 'expense.restore',
        'maintenance.create', 'maintenance.update',
        'maintenance.archive', 'maintenance.restore',
        'maintenance.permanent_delete',
    }

    target_types = [
        kind for kind, item in resource_map.items()
        if item in readable and (not resource or item == resource)
    ]
    if not target_types:
        return [], 0

    actor_join = and_(
        User.id == AuditLog.actor_user_id,
        User.customer_account_id == user.customer_account_id,
    )
    actor_name = func.coalesce(
        func.nullif(User.full_name, ''),
        User.username,
    )

    filters = [
        AuditLog.customer_account_id == user.customer_account_id,
        AuditLog.target_type.in_(target_types),
        AuditLog.action.in_(allowed_actions),
    ]

    if action:
        filters.append(AuditLog.action == action)

    if date_from:
        filters.append(
            AuditLog.created_at >= datetime.combine(date_from, time.min)
        )
    if date_to:
        filters.append(
            AuditLog.created_at < datetime.combine(
                date_to + timedelta(days=1), time.min
            )
        )

    if q and q.strip():
        term = f"%{q.strip()}%"
        filters.append(or_(
            AuditLog.action.ilike(term),
            AuditLog.target_type.ilike(term),
            AuditLog.target_id.ilike(term),
            AuditLog.details.ilike(term),
            User.full_name.ilike(term),
            User.username.ilike(term),
        ))

    total = (
        db.query(func.count(AuditLog.id))
        .select_from(AuditLog)
        .outerjoin(User, actor_join)
        .filter(*filters)
        .scalar()
    ) or 0

    rows = (
        db.query(AuditLog, actor_name.label('actor_name'))
        .outerjoin(User, actor_join)
        .filter(*filters)
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )

    names = {}

    def load_names(model, ids, field):
        if not ids:
            return
        records = (
            db.query(model.id, field)
            .filter(
                model.customer_account_id == user.customer_account_id,
                model.id.in_(ids),
            )
            .all()
        )
        names.update({
            (model.__tablename__, str(row[0])): row[1]
            for row in records
        })

    ids_by_type = {}
    for row, _actor in rows:
        item_resource = resource_map.get(row.target_type)
        if item_resource not in readable or not row.target_id:
            continue
        ids_by_type.setdefault(row.target_type, set()).add(row.target_id)

    model_fields = {
        'properties': (Property, Property.name),
        'units': (Unit, Unit.number),
        'unit': (Unit, Unit.number),
        'tenants': (Tenant, Tenant.name),
        'contracts': (Contract, None),
        'contract': (Contract, None),
        'payments': (RentPayment, None),
        'payment': (RentPayment, None),
        'expenses': (PropertyExpense, None),
        'expense': (PropertyExpense, None),
        'maintenance': (MaintenanceRequest, MaintenanceRequest.title),
        'meters': (Meter, Meter.meter_number),
    }

    for kind, ids in ids_by_type.items():
        model, field = model_fields[kind]
        if field is not None:
            load_names(model, ids, field)
        else:
            records = (
                db.query(model)
                .filter(
                    model.customer_account_id == user.customer_account_id,
                    model.id.in_(ids),
                )
                .all()
            )
            for record in records:
                if kind in ('contracts', 'contract'):
                    prop = db.query(Property.name).filter(
                        Property.id == record.property_id,
                        Property.customer_account_id == user.customer_account_id,
                    ).scalar()
                    tenant = db.query(Tenant.name).filter(
                        Tenant.id == record.tenant_id,
                        Tenant.customer_account_id == user.customer_account_id,
                    ).scalar()
                    name = ' · '.join(
                        part for part in (prop, tenant) if part
                    )
                elif kind in ('payments', 'payment'):
                    contract = db.query(Contract).filter(
                        Contract.id == record.contract_id,
                        Contract.customer_account_id == user.customer_account_id,
                    ).first()
                    name = ''
                    if contract:
                        prop = db.query(Property.name).filter(
                            Property.id == contract.property_id,
                            Property.customer_account_id == user.customer_account_id,
                        ).scalar()
                        tenant = db.query(Tenant.name).filter(
                            Tenant.id == contract.tenant_id,
                            Tenant.customer_account_id == user.customer_account_id,
                        ).scalar()
                        name = ' · '.join(
                            part for part in (prop, tenant) if part
                        )
                elif kind in ('expenses', 'expense'):
                    name = db.query(Property.name).filter(
                        Property.id == record.property_id,
                        Property.customer_account_id == user.customer_account_id,
                    ).scalar() or ''
                else:
                    name = ''
                names[(model.__tablename__, str(record.id))] = name

    result = []
    for row, actor in rows:
        item_resource = resource_map.get(row.target_type)
        if item_resource not in readable:
            continue

        model = model_fields[row.target_type][0]
        target_name = names.get(
            (model.__tablename__, str(row.target_id)),
            '',
        )
        result.append({
            'id': row.id,
            'action': row.action,
            'resource': item_resource,
            'target_id': row.target_id,
            'target_name': target_name,
            'actor_name': actor or '',
            'created_at': row.created_at,
        })

    return result, total


@router.get('/dashboard/recent-activity')
def recent_activity(db=DB, user=UserDep):
    result, _ = _recent_activity_data(db, user, limit=5, offset=0)
    return result


@router.get('/activity-log')
def activity_log(
    limit: int = Query(20, ge=20, le=100),
    skip: int = Query(0, ge=0),
    q: Optional[str] = Query(None, max_length=120),
    resource: Optional[str] = Query(None),
    action: Optional[str] = Query(None),
    date_from: Optional[date] = Query(None),
    date_to: Optional[date] = Query(None),
    db=DB,
    user=UserDep,
):
    if limit not in (20, 50, 100):
        raise HTTPException(422, 'Limit must be 20, 50, or 100.')

    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, 'Start date must be before end date.')

    valid_resources = {
        'properties', 'units', 'tenants', 'contracts',
        'payments', 'expenses', 'maintenance', 'meters',
    }
    if resource and resource not in valid_resources:
        raise HTTPException(422, 'Invalid activity resource.')

    items, total = _recent_activity_data(
        db, user, limit, skip,
        q=q,
        resource=resource,
        action=action,
        date_from=date_from,
        date_to=date_to,
    )
    return {
        'items': items,
        'total': total,
        'skip': skip,
        'limit': limit,
    }


@router.get('/dashboard/analytics')
def analytics(preset:Preset='6',start:Optional[date]=None,end:Optional[date]=None,property_id:Optional[int]=None,db=DB,user=UserDep):
    finance_access(db,user);ensure(db,user,'dashboard')
    if property_id:get(db,Property,property_id,user)
    first,last=period(preset,start,end)
    cs,ps,es=portfolio(db,user,property_id)
    rows=[];cursor=first.replace(day=1)
    while cursor<=last:
        next_month=month_add(cursor,1)
        rows.append({'month':cursor.strftime('%Y-%m'),**totals(cs,ps,es,max(cursor,first),min(last,next_month-timedelta(days=1)))})
        cursor=next_month
    span=(last-first).days+1
    previous_end=first-timedelta(days=1);previous_start=previous_end-timedelta(days=span-1)
    return {'start':first,'end':last,'months':rows,'totals':totals(cs,ps,es,first,last),'previous':totals(cs,ps,es,previous_start,previous_end),'previous_start':previous_start,'previous_end':previous_end,'basis':'Revenue is contractual accrual prorated over calendar days. Net income equals contractual revenue minus expenses. Cash collections use the payment date. Comparison uses the preceding period with the same number of days.'}


@router.get('/calendar/events')
def calendar_events(
    start: date,
    end: date,
    property_id: Optional[int] = None,
    db=DB,
    user=UserDep,
):
    if start > end or (end - start).days > 366:
        raise HTTPException(422, 'Invalid calendar date range. Maximum range is 366 days.')

    resources = ('contracts', 'payments', 'maintenance')
    access = {resource: allowed(db, user, resource) for resource in resources}
    if not any(access.values()):
        raise HTTPException(403, 'You do not have permission to view calendar events.')

    if property_id is not None:
        get(db, Property, property_id, user)

    events = []

    if access['contracts'] or access['payments']:
        contracts_query = scope(db, Contract, user)
        if property_id is not None:
            contracts_query = contracts_query.filter(Contract.property_id == property_id)
        contracts = contracts_query.all()

        if access['contracts']:
            for contract in contracts:
                if contract.status not in (ContractStatus.ACTIVE, ContractStatus.EXPIRED):
                    continue

                property_name = contract.property.name if contract.property else ''
                tenant_name = contract.tenant.name if contract.tenant else ''
                subtitle = ' · '.join(
                    value for value in (tenant_name, property_name) if value
                )

                contract_dates = (
                    ('start', local_day(contract.start_date), 'Contract starts'),
                    ('end', local_day(contract.end_date), 'Contract ends'),
                )
                for kind, event_date, title in contract_dates:
                    if start <= event_date <= end:
                        events.append({
                            'id': f'contract:{contract.id}:{kind}',
                            'type': f'contract_{kind}',
                            'date': event_date.isoformat(),
                            'title': title,
                            'subtitle': subtitle,
                            'property_id': contract.property_id,
                            'property_name': property_name,
                            'amount': None,
                            'status': contract.status.value,
                            'href': f'/contracts/{contract.id}',
                        })

        if access['payments']:
            contract_ids = [contract.id for contract in contracts]
            payments = (
                scope(db, RentPayment, user)
                .filter(RentPayment.contract_id.in_(contract_ids))
                .all()
                if contract_ids else []
            )
            paid_by_contract = payment_totals_by_contract(payments, as_of=today())
            for contract in contracts:
                for due in outstanding(contract, paid_by_contract):
                    due_date = date.fromisoformat(due['due_date'])
                    if not start <= due_date <= end:
                        continue

                    # Do not disclose contract or tenant details when the
                    # user has payment access but not contract access.
                    can_view_contract = access['contracts']
                    property_name = (
                        contract.property.name
                        if can_view_contract and contract.property else ''
                    )
                    subtitle = (
                        f"{due['tenant']} · {property_name}"
                        if can_view_contract and property_name else
                        due['tenant'] if can_view_contract else ''
                    )
                    events.append({
                        'id': f"rent:{contract.id}:{due_date.isoformat()}",
                        'type': 'rent_due',
                        'date': due_date.isoformat(),
                        'title': 'Rent payment due',
                        'subtitle': subtitle,
                        'property_id': contract.property_id if can_view_contract else None,
                        'property_name': property_name,
                        'amount': due['outstanding'],
                        'status': 'overdue' if due['overdue'] else 'due',
                        'href': f'/payments?contract_id={contract.id}',
                    })

    if access['maintenance']:
        maintenance_query = scope(db, MaintenanceRequest, user).filter(
            MaintenanceRequest.archived_at.is_(None),
            MaintenanceRequest.status != 'completed',
            MaintenanceRequest.due_date.is_not(None),
        )
        if property_id is not None:
            maintenance_query = maintenance_query.filter(
                MaintenanceRequest.property_id == property_id
            )

        for request in maintenance_query.all():
            event_date = local_day(request.due_date)
            if not start <= event_date <= end:
                continue

            property_name = (
                get(db, Property, request.property_id, user).name
            )
            events.append({
                'id': f'maintenance:{request.id}',
                'type': 'maintenance',
                'date': event_date.isoformat(),
                'title': request.title,
                'subtitle': property_name,
                'property_id': request.property_id,
                'property_name': property_name,
                'amount': None,
                'status': request.status,
                'href': f'/maintenance?record={request.id}',
            })

    events.sort(key=lambda event: (event['date'], event['type'], event['id']))
    return {
        'start': start.isoformat(),
        'end': end.isoformat(),
        'events': events,
        'count': len(events),
    }


@router.get('/alerts')
@router.get('/dashboard/alerts')
def alerts(db=DB,user=UserDep):
    ensure(db,user,'dashboard');now=today();items=[];counts={}
    def add(kind,title,text,href,due=None,amount=None,property_id=None,property_name=None,record_id=None):
        counts[kind]=counts.get(kind,0)+1
        items.append({'type':kind,'title':title,'description':text,'href':href,'date':due,'amount':amount,'id':f'{kind}:{record_id or href}:{due or ""}','property_id':property_id,'property_name':property_name,'days_until':(due-now).days if due else None,'is_overdue':bool(due and due<now)})
    if allowed(db,user,'contracts'):
        cs=scope(db,Contract,user).all()
        ps=scope(db,RentPayment,user).all() if allowed(db,user,'payments') else None
        paid_by_contract = payment_totals_by_contract(ps, as_of=now) if ps is not None else None
        by_id={c.id:c for c in cs};renewed=set()
        for fresh in cs:
            marker=(fresh.notes or '').removeprefix('Renewal of contract #')
            if (fresh.notes or '').startswith('Renewal of contract #') and marker.isdecimal() and fresh.status in (ContractStatus.ACTIVE,ContractStatus.EXPIRED):
                parent=by_id.get(int(marker))
                if parent and parent.property_id==fresh.property_id and parent.tenant_id==fresh.tenant_id and local_day(fresh.start_date)>local_day(parent.end_date):renewed.add(parent.id)

        for c in cs:
            name=f"{(c.tenant.name if c.tenant else '')} · {(c.property.name if c.property else '')} · Contract #{c.id}"
            end=local_day(c.end_date)
            if c.id not in renewed and c.status==ContractStatus.ACTIVE and now<=end<=now+timedelta(days=30):add('expiring','Contract expiring soon',name,f'/contracts/{c.id}',end,property_id=c.property_id,property_name=c.property.name if c.property else '',record_id=c.id)
            if c.id not in renewed and c.status in (ContractStatus.ACTIVE,ContractStatus.EXPIRED) and end<now:add('renewal','Contract renewal needs review',name,f'/contracts/{c.id}',end,property_id=c.property_id,property_name=c.property.name if c.property else '',record_id=c.id)
            if ps is not None:
                for due in outstanding(c, paid_by_contract, as_of=now):
                    when=date.fromisoformat(due['due_date'])
                    if when<now:add('overdue','Overdue contractual rent',name,due['href'],when,due['outstanding'],property_id=c.property_id,property_name=c.property.name if c.property else '',record_id=c.id)
                    elif when<=now+timedelta(days=7):add('due','Payment due within 7 days',name,due['href'],when,due['outstanding'],property_id=c.property_id,property_name=c.property.name if c.property else '',record_id=c.id)
    if allowed(db,user,'properties'):
        for u in scope(db,Unit,user).all():
            if unit_view(db,u,user)['status']=='available':add('vacant',f'Unit {u.number} is vacant','A registered detailed unit with no linked active contract',f'/units/{u.id}')
    if allowed(db,user,'meters'):
        for m in scope(db,Meter,user).all():
            last=scope(db,MeterReading,user).filter(MeterReading.meter_id==m.id).order_by(MeterReading.reading_date.desc()).first()
            if not last or local_day(last.reading_date)<now-timedelta(days=30):add('meter','Meter reading needs attention',f'Meter {m.meter_number} · No reading in the last 30 days',f'/calculation?meter={m.id}')
            if last and last.total_cost>0:add('bill','Recorded meter bill for review',f'Meter {m.meter_number} · Latest recorded bill; payment status is not tracked',f'/calculation?meter={m.id}',local_day(last.reading_date),last.total_cost)
    if allowed(db,user,'maintenance'):
        for m in scope(db,MaintenanceRequest,user).filter(MaintenanceRequest.status!='completed').all():
            if m.due_date and local_day(m.due_date)<=now+timedelta(days=7):add('maintenance','Maintenance request needs attention',m.title,f'/maintenance?record={m.id}',local_day(m.due_date),property_id=m.property_id,property_name=get(db,Property,m.property_id,user).name,record_id=m.id)
    order={'overdue':0,'renewal':1,'expiring':2,'due':3,'maintenance':4,'meter':5,'bill':6,'vacant':7}
    items.sort(key=lambda a:(order.get(a['type'],9),str(a['date'] or '')))
    active_ids = [item["id"] for item in items]

    # Remove read markers for alerts that are no longer active.
    stale_query = db.query(AlertReadState).filter(
        AlertReadState.user_id == user.id
    )
    if active_ids:
        stale_query = stale_query.filter(
            AlertReadState.alert_id.notin_(active_ids)
        )
    stale_query.delete(synchronize_session=False)
    db.commit()

    read_ids = {
        row.alert_id
        for row in db.query(AlertReadState)
        .filter(
            AlertReadState.user_id == user.id,
            AlertReadState.alert_id.in_(active_ids),
        )
        .all()
    } if active_ids else set()
    for item in items:
        item["is_read"] = item["id"] in read_ids

    return {
        "items": items,
        "counts": counts,
        "unread_count": sum(1 for item in items if not item["is_read"]),
        "as_of": now,
        "basis": "Installments run monthly from the contract start, allocating recorded payments oldest first and prorating the final period. Legacy contracts without linked units do not imply vacant units.",
    }



@router.post('/alerts/read')
def mark_alert_read(data: AlertReadBody, db=DB, user=UserDep):
    ensure(db, user, 'dashboard')
    alert_id = data.alert_id.strip()
    if not alert_id:
        raise HTTPException(422, 'Alert ID is required.')

    # Only allow marking an alert that is currently active and visible
    # to this user. The GET handler also prunes stale read markers.
    current_alerts = alerts(db=db, user=user)
    if not any(item["id"] == alert_id for item in current_alerts["items"]):
        raise HTTPException(404, "Alert not found or no longer active.")

    existing = (
        db.query(AlertReadState)
        .filter(
            AlertReadState.user_id == user.id,
            AlertReadState.alert_id == alert_id,
        )
        .first()
    )
    if existing:
        return {"ok": True, "is_read": True}

    db.add(AlertReadState(user_id=user.id, alert_id=alert_id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
    return {"ok": True, "is_read": True}


@router.post('/alerts/unread')
def mark_alert_unread(data: AlertReadBody, db=DB, user=UserDep):
    ensure(db, user, 'dashboard')
    alert_id = data.alert_id.strip()
    if not alert_id:
        raise HTTPException(422, 'Alert ID is required.')

    # Confirm that the alert is still active and visible to this user.
    current_alerts = alerts(db=db, user=user)
    if not any(item["id"] == alert_id for item in current_alerts["items"]):
        raise HTTPException(404, "Alert not found or no longer active.")

    db.query(AlertReadState).filter(
        AlertReadState.user_id == user.id,
        AlertReadState.alert_id == alert_id,
    ).delete(synchronize_session=False)
    db.commit()
    return {"ok": True, "is_read": False}


@router.get('/search')
def search(q:str=Query(min_length=1,max_length=100),db=DB,user=UserDep):
    query=q.strip().translate(str.maketrans('٠١٢٣٤٥٦٧٨٩','0123456789'));pattern='%'+query.replace('\\','\\\\').replace('%','\\%').replace('_','\\_')+'%';items=[]
    def like(column):return column.ilike(pattern,escape='\\')
    def add(type,id,title,subtitle,href):items.append({'type':type,'id':id,'title':title,'subtitle':subtitle or '', 'href':href})
    if allowed(db,user,'properties'):
        for p in scope(db,Property,user).filter(or_(like(Property.name),like(Property.address),like(Property.city))).limit(10):add('Property',p.id,p.name,p.address,f'/properties/{p.id}')
        for u in scope(db,Unit,user).filter(or_(like(Unit.number),like(Unit.description))).limit(10):add('Unit',u.id,f'Unit {u.number}',get(db,Property,u.property_id,user).name,f'/units/{u.id}')
    if allowed(db,user,'tenants'):
        for t in scope(db,Tenant,user).filter(or_(like(Tenant.name),like(Tenant.phone),like(Tenant.email),like(Tenant.national_id))).limit(10):add('Tenant',t.id,t.name,t.phone,f'/tenants/{t.id}')
    if allowed(db,user,'contracts'):
        for c in scope(db,Contract,user).filter(or_(like(func.cast(Contract.id, String)),like(Contract.notes))).limit(10):add('Contract',c.id,f'Contract #{c.id}',c.tenant.name if c.tenant else '',f'/contracts/{c.id}')
    if allowed(db,user,'meters'):
        for m in scope(db,Meter,user).filter(like(Meter.meter_number)).limit(10):add('Meter',m.id,m.meter_number,'Registered meter',f'/calculation?meter={m.id}')
    if allowed(db,user,'expenses'):
        for e in scope(db,PropertyExpense,user).filter(or_(like(PropertyExpense.category),like(PropertyExpense.invoice_reference),like(PropertyExpense.description))).limit(10):add('Expense',e.id,e.category,e.invoice_reference,f'/payments?expense={e.id}')
    if allowed(db,user,'maintenance'):
        for m in scope(db,MaintenanceRequest,user).filter(or_(like(MaintenanceRequest.title),like(MaintenanceRequest.description))).limit(10):add('Maintenance',m.id,m.title,m.status,f'/maintenance?record={m.id}')
    if allowed(db,user,'payments'):
        payment_query = or_(
            like(func.cast(RentPayment.id, String)),
            like(func.cast(RentPayment.contract_id, String)),
            like(func.cast(RentPayment.amount, String)),
            like(RentPayment.transaction_code),
            like(RentPayment.method),
            like(RentPayment.notes),
        )
        for payment in scope(db,RentPayment,user).filter(payment_query).limit(10):
            contract = payment.contract
            tenant_name = (
                contract.tenant.name
                if contract and contract.tenant and allowed(db,user,'tenants')
                else f'Contract #{payment.contract_id}'
            )
            add(
                'Payment',
                payment.id,
                f'Collection #{payment.id}',
                tenant_name,
                f'/payments?contract_id={payment.contract_id}',
            )
    return {'items':items}

class UnitData(BaseModel):
    model_config=ConfigDict(str_strip_whitespace=True)
    number:str=Field(min_length=1,max_length=50)
    floor:Optional[str]=Field(None,max_length=50)
    description:Optional[str]=Field(None,max_length=3000)
    status:Literal['available','maintenance']='available'

class BulkUnitsData(BaseModel):
    units: list[UnitData] = Field(min_length=1, max_length=2000)

class PropertySetupData(BaseModel):
    property: PropertyCreate
    units: list[UnitData] = Field(default_factory=list, max_length=10000)

@router.post('/property-setup',status_code=201)
def create_property_setup(data:PropertySetupData,db=DB,user=UserDep):
    ensure(db,user,'properties','create')
    numbers=[unit.number for unit in data.units]
    if len(numbers)!=len(set(numbers)):
        raise HTTPException(409,'Unit numbers must be unique within this building.')
    p=Property(**data.property.model_dump(),customer_account_id=user.customer_account_id)
    db.add(p);db.flush()
    units=[Unit(**unit.model_dump(),property_id=p.id,customer_account_id=user.customer_account_id) for unit in data.units]
    db.add_all(units)
    p.total_units=max(p.total_units or 0,len(units))
    audit(db,user,'property.create','property',p.id)
    if units:
        audit(db,user,'unit.bulk_create','property',p.id)
    commit(db)
    return {'id':p.id,'name':p.name,'units_created':len(units)}

@router.post('/properties/{id}/units',status_code=201)
def create_unit(id:int,data:UnitData,db=DB,user=UserDep):
    ensure(db,user,'properties','create');p=get(db,Property,id,user)
    if p.archived_at:raise HTTPException(409,'Restore the property before adding new records.')
    if scope(db,Unit,user,include_archived=True).filter(Unit.property_id==p.id,Unit.number==data.number).first():raise HTTPException(409,'This unit number is already registered for this property.')
    u=Unit(**data.model_dump(),property_id=p.id,customer_account_id=user.customer_account_id);db.add(u);db.flush()
    count=scope(db,Unit,user).filter(Unit.property_id==p.id).count();p.total_units=max(p.total_units or 0,count)
    audit(db,user,'unit.create','unit',u.id);commit(db);return unit_view(db,u,user)

@router.post('/properties/{id}/units/bulk',status_code=201)
def create_units_bulk(id:int,data:BulkUnitsData,db=DB,user=UserDep):
    ensure(db,user,'properties','create');p=get(db,Property,id,user)
    if p.archived_at:raise HTTPException(409,'Restore the property before adding new records.')
    numbers=[unit.number for unit in data.units]
    if len(numbers)!=len(set(numbers)):
        raise HTTPException(409,'Unit numbers must be unique within this batch.')
    existing=set()
    for start in range(0,len(numbers),500):
        chunk=numbers[start:start+500]
        existing.update(row[0] for row in scope(db,Unit,user,include_archived=True).filter(Unit.property_id==p.id,Unit.number.in_(chunk)).with_entities(Unit.number).all())
    if existing:
        raise HTTPException(409,'One or more unit numbers are already registered for this property.')
    created=[Unit(**unit.model_dump(),property_id=p.id,customer_account_id=user.customer_account_id) for unit in data.units]
    db.add_all(created);db.flush()
    count=scope(db,Unit,user).filter(Unit.property_id==p.id).count()
    p.total_units=max(p.total_units or 0,count)
    audit(db,user,'unit.bulk_create','property',p.id);commit(db)
    return {'created':len(created),'property_id':p.id,'total_units':count}

@router.get('/property-unit-summaries')
def property_unit_summaries(db=DB,user=UserDep):
    ensure(db,user,'properties')
    # Count registered units in SQL; a correlated active-contract check avoids
    # loading each unit and its contracts into Python for the portfolio view.
    current_day=today()
    day_start_utc=datetime.combine(current_day,time.min,tzinfo=RIYADH).astimezone(timezone.utc)
    next_day_utc=datetime.combine(current_day+timedelta(days=1),time.min,tzinfo=RIYADH).astimezone(timezone.utc)
    live_contract=exists().where(
        Contract.unit_id==Unit.id,
        Contract.customer_account_id==user.customer_account_id,
        Contract.status==ContractStatus.ACTIVE,
        Contract.start_date<next_day_utc,
        Contract.end_date>=day_start_utc,
    )
    rows=(db.query(
        Unit.property_id,
        func.count(Unit.id).label('total'),
        func.sum(case((live_contract,1),else_=0)).label('occupied'),
        func.sum(case((and_(~live_contract,Unit.status=='available'),1),else_=0)).label('available'),
        func.sum(case((and_(~live_contract,Unit.status=='maintenance'),1),else_=0)).label('maintenance'),
    ).join(Property,Property.id==Unit.property_id)
      .filter(Unit.customer_account_id==user.customer_account_id,Unit.archived_at.is_(None),Property.archived_at.is_(None))
      .group_by(Unit.property_id).all())
    return [{'property_id':r.property_id,'total':r.total or 0,'occupied':r.occupied or 0,'available':r.available or 0,'maintenance':r.maintenance or 0} for r in rows]

@router.get('/properties/{id}/unit-floors')
def property_unit_floors(id:int,db=DB,user=UserDep):
    ensure(db,user,'properties');p=get(db,Property,id,user)
    current_day=today()
    day_start_utc=datetime.combine(current_day,time.min,tzinfo=RIYADH).astimezone(timezone.utc)
    next_day_utc=datetime.combine(current_day+timedelta(days=1),time.min,tzinfo=RIYADH).astimezone(timezone.utc)
    live_contract=exists().where(
        Contract.unit_id==Unit.id,
        Contract.customer_account_id==user.customer_account_id,
        Contract.status==ContractStatus.ACTIVE,
        Contract.start_date<next_day_utc,
        Contract.end_date>=day_start_utc,
    )
    rows=(scope(db,Unit,user)
      .filter(Unit.property_id==p.id)
      .with_entities(
        Unit.floor.label('floor'),
        func.count(Unit.id).label('total'),
        func.sum(case((live_contract,1),else_=0)).label('occupied'),
        func.sum(case((and_(~live_contract,Unit.status=='available'),1),else_=0)).label('available'),
        func.sum(case((and_(~live_contract,Unit.status=='maintenance'),1),else_=0)).label('maintenance'),
      ).group_by(Unit.floor).all())
    floors=[{'floor':row.floor or '', 'total':row.total or 0, 'occupied':row.occupied or 0, 'available':row.available or 0, 'maintenance':row.maintenance or 0} for row in rows]
    floors.sort(key=lambda row:(0,int(row['floor'])) if row['floor'].lstrip('-').isdigit() else (1,row['floor'].casefold()))
    return {'property_id':p.id,'property_name':p.name,'property_type':p.property_type.value,'floors':floors}

@router.get('/units')
def list_units(
    status: Optional[str] = Query(None),
    property_id: Optional[int] = Query(None),
    db=DB,
    user=UserDep,
):
    ensure(db, user, 'properties')
    if status and status not in ('available', 'occupied', 'maintenance'):
        raise HTTPException(422, 'Invalid unit status.')
    query = scope(db, Unit, user).join(Property, Unit.property_id == Property.id)
    if property_id is not None:
        query = query.filter(Unit.property_id == property_id)
    rows = query.order_by(Property.name, Unit.number).all()
    result = []
    for unit in rows:
        prop = get(db, Property, unit.property_id, user)
        item = unit_view(db, unit, user)
        item['property_name'] = prop.name
        if status is None or item['status'] == status:
            result.append(item)
    return result



@router.get('/units/page')
def list_units_page(
    skip: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
    status: Optional[str] = Query(None),
    property_id: Optional[int] = Query(None, gt=0),
    floor: Optional[str] = Query(None, max_length=50),
    q: Optional[str] = Query(None, max_length=100),
    archived_only: bool = Query(False),
    db=DB,
    user=UserDep,
):
    ensure(db, user, 'properties')

    if status and status not in ('available', 'occupied', 'maintenance'):
        raise HTTPException(422, 'Invalid unit status.')
    if archived_only and status:
        raise HTTPException(422, 'Status filtering is not available for archived units.')

    account_id = user.customer_account_id or -1
    current_day = today()

    # contract_live() treats naive stored datetimes as UTC,
    # then converts them to Riyadh local dates.
    day_start_utc = datetime.combine(
        current_day, time.min, tzinfo=RIYADH
    ).astimezone(timezone.utc)

    next_day_utc = datetime.combine(
        current_day + timedelta(days=1), time.min, tzinfo=RIYADH
    ).astimezone(timezone.utc)

    live_contract = exists().where(
        Contract.unit_id == Unit.id,
        Contract.customer_account_id == account_id,
        Contract.status == ContractStatus.ACTIVE,
        Contract.start_date < next_day_utc,
        Contract.end_date >= day_start_utc,
    )

    base = (
        scope(db, Unit, user, include_archived=archived_only)
        .join(Property, Unit.property_id == Property.id)
        .filter(
            Property.customer_account_id == account_id,
            Property.archived_at.is_(None),
        )
    )

    if archived_only:
        base = base.filter(Unit.archived_at.is_not(None))

    if property_id is not None:
        base = base.filter(Unit.property_id == property_id)

    if floor is not None:
        base = base.filter(Unit.floor == floor)

    term = (q or '').strip()
    if term:
        pattern = f'%{term}%'
        base = base.filter(or_(
            Unit.number.ilike(pattern),
            Unit.floor.ilike(pattern),
            Property.name.ilike(pattern),
            Property.city.ilike(pattern),
            Property.area.ilike(pattern),
        ))

    is_maintenance = and_(~live_contract, Unit.status == 'maintenance')
    is_available = and_(~live_contract, Unit.status == 'available')

    stats = base.with_entities(
        func.count(Unit.id),
        func.coalesce(func.sum(case((live_contract, 1), else_=0)), 0),
        func.coalesce(func.sum(case((is_available, 1), else_=0)), 0),
        func.coalesce(func.sum(case((is_maintenance, 1), else_=0)), 0),
    ).one()

    all_count, occupied_count, available_count, maintenance_count = (
        int(value or 0) for value in stats
    )

    filtered = base
    if status == 'occupied':
        filtered = filtered.filter(live_contract)
    elif status == 'available':
        filtered = filtered.filter(is_available)
    elif status == 'maintenance':
        filtered = filtered.filter(is_maintenance)

    total = filtered.count()

    rows = (
        filtered
        .with_entities(Unit, Property.name)
        .order_by(Property.name, Unit.number, Unit.id)
        .offset(skip)
        .limit(limit)
        .all()
    )

    unit_ids = [unit.id for unit, _ in rows]
    active_by_unit = {}

    if unit_ids:
        contract_rows = (
            db.query(Contract, Tenant.name)
            .outerjoin(Tenant, Tenant.id == Contract.tenant_id)
            .filter(
                Contract.customer_account_id == account_id,
                Contract.unit_id.in_(unit_ids),
                Contract.status == ContractStatus.ACTIVE,
                Contract.start_date < next_day_utc,
                Contract.end_date >= day_start_utc,
            )
            .order_by(Contract.id)
            .all()
        )

        for contract, tenant_name in contract_rows:
            if contract_live(contract, current_day):
                active_by_unit.setdefault(
                    contract.unit_id, (contract, tenant_name)
                )

    can_read_tenants = allowed(db, user, 'tenants')
    can_read_contracts = allowed(db, user, 'contracts')

    items = []
    for unit, property_name in rows:
        active = active_by_unit.get(unit.id)
        contract = active[0] if active else None
        tenant_name = active[1] if active else None

        items.append({
            'archived_at': unit.archived_at,
            'id': unit.id,
            'property_id': unit.property_id,
            'property_name': property_name,
            'number': unit.number,
            'floor': unit.floor,
            'description': unit.description,
            'status': 'occupied' if contract else unit.status,
            'tenant_id': contract.tenant_id if contract and can_read_tenants else None,
            'tenant': tenant_name if contract and can_read_tenants else None,
            'contract_id': contract.id if contract and can_read_contracts else None,
        })

    return {
        'items': items,
        'total': total,
        'skip': skip,
        'limit': limit,
        'counts': {
            'total': all_count,
            'occupied': occupied_count,
            'available': available_count,
            'maintenance': maintenance_count,
        },
    }


@router.get('/units/{id}')
def unit_detail(id:int,db=DB,user=UserDep):
    ensure(db,user,'properties');u=get(db,Unit,id,user);p=get(db,Property,u.property_id,user)
    result={**unit_view(db,u,user),'property_name':p.name,'contracts':[],'expenses':[],'maintenance':[]}
    if allowed(db,user,'contracts'):result['contracts']=[contract_view(c) for c in scope(db,Contract,user).filter(Contract.unit_id==u.id)]
    if allowed(db,user,'expenses'):
        result['expenses']=[{'id':e.id,'category':e.category,'amount':e.amount,'spent_at':e.spent_at} for e in scope(db,PropertyExpense,user).filter(PropertyExpense.unit_id==u.id)]
    if allowed(db,user,'maintenance'):
        result['maintenance']=[maintenance_view(db,m,user) for m in scope(db,MaintenanceRequest,user).filter(MaintenanceRequest.unit_id==u.id)]
    return result

@router.put('/units/{id}')
def update_unit(id:int,data:UnitData,db=DB,user=UserDep):
    ensure(db,user,'properties','update');u=get(db,Unit,id,user)
    if scope(db,Unit,user,include_archived=True).filter(Unit.property_id==u.property_id,Unit.number==data.number,Unit.id!=id).first():raise HTTPException(409,'This unit number is already registered for this property.')
    if data.status=='maintenance' and any(contract_live(c) for c in scope(db,Contract,user).filter(Contract.unit_id==u.id)):raise HTTPException(409,'The unit has an active rental contract and cannot be marked under maintenance.')
    for k,v in data.model_dump().items():setattr(u,k,v)
    audit(db,user,'unit.update','unit',u.id);commit(db);return unit_view(db,u,user)

@router.get('/properties/{id}/overview')
def property_overview(id:int,db=DB,user=UserDep):
    ensure(db,user,'properties');p=get(db,Property,id,user)

    account_id = user.customer_account_id or -1
    current_day = today()
    day_start_utc = datetime.combine(
        current_day, time.min, tzinfo=RIYADH
    ).astimezone(timezone.utc)
    next_day_utc = datetime.combine(
        current_day + timedelta(days=1), time.min, tzinfo=RIYADH
    ).astimezone(timezone.utc)

    live_unit_contract = exists().where(
        Contract.unit_id == Unit.id,
        Contract.customer_account_id == account_id,
        Contract.status == ContractStatus.ACTIVE,
        Contract.start_date < next_day_utc,
        Contract.end_date >= day_start_utc,
    )

    unit_stats = (
        scope(db, Unit, user, include_archived=True)
        .filter(Unit.property_id == id)
        .with_entities(
            func.coalesce(func.sum(case(
                (Unit.archived_at.is_(None), 1), else_=0
            )), 0),
            func.coalesce(func.sum(case((
                and_(Unit.archived_at.is_(None), live_unit_contract), 1
            ), else_=0)), 0),
            func.coalesce(func.sum(case((
                and_(
                    Unit.archived_at.is_(None),
                    ~live_unit_contract,
                    Unit.status == 'available',
                ), 1
            ), else_=0)), 0),
            func.coalesce(func.sum(case((
                and_(
                    Unit.archived_at.is_(None),
                    ~live_unit_contract,
                    Unit.status == 'maintenance',
                ), 1
            ), else_=0)), 0),
            func.coalesce(func.sum(case((
                Unit.archived_at.is_not(None), 1
            ), else_=0)), 0),
        )
        .one()
    )

    active_units, occupied_units, available_units, maintenance_units, archived_units = (
        int(value or 0) for value in unit_stats
    )

    result={
        'archived_at':p.archived_at,
        'id':p.id,
        'name':p.name,
        'address':p.address,
        'city':p.city,
        'description':p.description,
        'property_type':p.property_type.value,
        'total_units':p.total_units,
        'legacy_occupied_units':p.occupied_units,
        'active_units_count':active_units,
        'unit_counts':{
            'total':active_units,
            'occupied':occupied_units,
            'available':available_units,
            'maintenance':maintenance_units,
            'archived':archived_units,
        },
        'photos':files(db,user,'properties',id),
        'tenants':[],
        'contracts':[],
        'meters':[],
        'finance':None,
        'unassigned_active_contracts':0,
    }
    if allowed(db,user,'tenants'):
        contract_tenant_ids=scope(db,Contract,user).filter(Contract.property_id==id).with_entities(Contract.tenant_id)
        tenant_rows=scope(db,Tenant,user).filter(or_(Tenant.property_id==id,Tenant.id.in_(contract_tenant_ids))).all()
        result['tenants']=[{'id':t.id,'name':t.name,'phone':t.phone} for t in tenant_rows]
    if allowed(db,user,'contracts'):
        cs=scope(db,Contract,user).filter(Contract.property_id==id).all();result['contracts']=[contract_view(c) for c in cs];result['unassigned_active_contracts']=sum(contract_live(c) and c.unit_id is None for c in cs)
    if allowed(db,user,'meters'):result['meters']=[{'id':m.id,'meter_number':m.meter_number,'meter_type':m.meter_type.value,'current_reading':m.current_reading} for m in scope(db,Meter,user).filter(Meter.property_id==id)]
    if all(allowed(db,user,r) for r in ('contracts','payments','expenses')):
        cs,ps,es=portfolio(db,user,id);now=today();result['finance']={'month':totals(cs,ps,es,now.replace(day=1),now),'year':totals(cs,ps,es,date(now.year,1,1),now)}
    return result

@router.get('/tenants/{id}/overview')
def tenant_overview(id:int,db=DB,user=UserDep):
    ensure(db,user,'tenants');t=get(db,Tenant,id,user)
    return {'id':t.id,'name':t.name,'phone':t.phone,'email':t.email,'property_id':t.property_id,'contracts':[contract_view(c) for c in scope(db,Contract,user).filter(Contract.tenant_id==id)] if allowed(db,user,'contracts') else []}

@router.get('/contracts/{id}/overview')
def contract_overview(id:int,db=DB,user=UserDep):
    ensure(db,user,'contracts');c=get(db,Contract,id,user);result={**contract_view(c),'dues':[],'payments':[]}
    if allowed(db,user,'payments'):
        ps=scope(db,RentPayment,user).filter(RentPayment.contract_id==id).all();result['dues']=outstanding(c,ps);result['payments']=[{'id':p.id,'amount':p.amount,'paid_at':p.paid_at,'method':p.method} for p in ps]
    return result

class ContractUnit(BaseModel):
    unit_id:Optional[int]=Field(None,gt=0)

@router.put('/contracts/{id}/unit')
def assign_unit(id:int,data:ContractUnit,db=DB,user=UserDep):
    ensure(db,user,'contracts','update');c=get(db,Contract,id,user)
    if data.unit_id:
        u=get(db,Unit,data.unit_id,user)
        if u.property_id!=c.property_id:raise HTTPException(422,'This unit does not belong to the selected property.')
        if u.archived_at or get(db,Property,u.property_id,user).archived_at:raise HTTPException(409,'Restore the property and unit before adding new records.')
        if u.status=='maintenance':raise HTTPException(409,'This unit is under maintenance.')
        conflicts=scope(db,Contract,user).filter(Contract.unit_id==u.id,Contract.id!=id,Contract.status==ContractStatus.ACTIVE,Contract.start_date<=c.end_date,Contract.end_date>=c.start_date).first()
        if conflicts:raise HTTPException(409,'This unit has an overlapping contract.')
    c.unit_id=data.unit_id;audit(db,user,'contract.unit','contract',id);commit(db);return contract_view(c)

class Renewal(BaseModel):
    model_config=ConfigDict(allow_inf_nan=False)
    start_date:date
    end_date:date
    monthly_rent:float=Field(gt=0)

@router.post('/contracts/{id}/renew',status_code=201)
def renew(id:int,data:Renewal,db=DB,user=UserDep):
    ensure(db,user,'contracts','create');c=get(db,Contract,id,user)
    if get(db,Property,c.property_id,user).archived_at:raise HTTPException(409,'Restore the property before adding new records.')
    if data.start_date<=local_day(c.end_date) or data.end_date<=data.start_date:raise HTTPException(422,'Start the renewal after the current contract ends, and choose a later end date.')
    duplicate=scope(db,Contract,user).filter(Contract.tenant_id==c.tenant_id,Contract.property_id==c.property_id,Contract.status==ContractStatus.ACTIVE,func.date(Contract.start_date)<=data.end_date,func.date(Contract.end_date)>=data.start_date).first()
    if duplicate:raise HTTPException(409,'This tenant and property have an overlapping contract period.')
    fresh=Contract(customer_account_id=user.customer_account_id,property_id=c.property_id,tenant_id=c.tenant_id,unit_id=c.unit_id,start_date=datetime.combine(data.start_date,datetime.min.time()),end_date=datetime.combine(data.end_date,datetime.min.time()),monthly_rent=data.monthly_rent,deposit_amount=c.deposit_amount,notes=f'Renewal of contract #{c.id}')
    if c.unit_id:
        u=get(db,Unit,c.unit_id,user)
        if u.archived_at or get(db,Property,u.property_id,user).archived_at:raise HTTPException(409,'Restore the property and unit before adding new records.')
        if u.status=='maintenance':raise HTTPException(409,'This unit is under maintenance.')
        conflict=scope(db,Contract,user).filter(Contract.unit_id==c.unit_id,Contract.status==ContractStatus.ACTIVE,Contract.start_date<=fresh.end_date,Contract.end_date>=fresh.start_date).first()
        if conflict:raise HTTPException(409,'This unit has an overlapping contract period.')
    db.add(fresh);db.flush();audit(db,user,'contract.renew','contract',fresh.id);commit(db);return contract_view(fresh)

class MaintenanceData(BaseModel):
    model_config=ConfigDict(str_strip_whitespace=True)
    property_id:int=Field(gt=0)
    unit_id:Optional[int]=Field(None,gt=0)
    title:str=Field(min_length=2,max_length=150)
    description:Optional[str]=Field(None,max_length=5000)
    priority:Literal['low','normal','urgent']='normal'
    status:Literal['open','in_progress','completed']='open'
    due_date:Optional[datetime]=None

def maintenance_view(db,m,user):
    unit_number = get(db,Unit,m.unit_id,user).number if m.unit_id else None
    return {'id':m.id,'property_id':m.property_id,'property_name':get(db,Property,m.property_id,user).name,'unit_id':m.unit_id,'unit_number':unit_number,'title':m.title,'description':m.description,'priority':m.priority,'status':m.status,'due_date':m.due_date,'created_at':m.created_at,'attachments':files(db,user,'maintenance',m.id)}

def validate_links(db,user,property_id,unit_id):
    if get(db,Property,property_id,user).archived_at:raise HTTPException(409,'Restore the property before adding new records.')
    if unit_id and get(db,Unit,unit_id,user).archived_at:raise HTTPException(409,'Restore the property and unit before adding new records.')
    if unit_id and get(db,Unit,unit_id,user).property_id!=property_id:raise HTTPException(422,'This unit does not belong to the selected property.')

@router.get('/maintenance')
def maintenance(archived:bool=False,db=DB,user=UserDep):
    ensure(db,user,'maintenance')
    query=scope(db,MaintenanceRequest,user,include_archived=archived)
    query=query.filter(MaintenanceRequest.archived_at.is_not(None) if archived else MaintenanceRequest.archived_at.is_(None))
    return [maintenance_view(db,m,user) for m in query.order_by(MaintenanceRequest.created_at.desc())]

@router.post('/maintenance',status_code=201)
def create_maintenance(data:MaintenanceData,db=DB,user=UserDep):
    ensure(db,user,'maintenance','create');validate_links(db,user,data.property_id,data.unit_id)
    m=MaintenanceRequest(**data.model_dump(),customer_account_id=user.customer_account_id);db.add(m);db.flush();audit(db,user,'maintenance.create','maintenance',m.id);commit(db);return maintenance_view(db,m,user)

@router.put('/maintenance/{id}')
def update_maintenance(id:int,data:MaintenanceData,db=DB,user=UserDep):
    ensure(db,user,'maintenance','update');m=get(db,MaintenanceRequest,id,user);validate_links(db,user,data.property_id,data.unit_id)
    for k,v in data.model_dump().items():setattr(m,k,v)
    audit(db,user,'maintenance.update','maintenance',id);commit(db);return maintenance_view(db,m,user)

@router.delete('/maintenance/{id}',status_code=204)
def archive_maintenance(id:int,db=DB,user=UserDep):
    ensure(db,user,'maintenance','archive');m=get(db,MaintenanceRequest,id,user);m.archived_at=datetime.utcnow();audit(db,user,'maintenance.archive','maintenance',id);commit(db)

@router.post('/maintenance/{id}/restore')
def restore_maintenance(id:int,db=DB,user=UserDep):
    ensure(db,user,'maintenance','archive');m=db.query(MaintenanceRequest).filter(MaintenanceRequest.id==id,MaintenanceRequest.customer_account_id==(user.customer_account_id or -1)).first()
    if not m:raise HTTPException(404,'Record not found')
    m.archived_at=None;audit(db,user,'maintenance.restore','maintenance',id);commit(db);return maintenance_view(db,m,user)


@router.delete('/maintenance/{id}/permanent',status_code=204)
def permanently_delete_maintenance(id:int,db=DB,user=UserDep):
    ensure(db,user,'maintenance','delete')
    m=db.query(MaintenanceRequest).filter(
        MaintenanceRequest.id==id,
        MaintenanceRequest.customer_account_id==(user.customer_account_id or -1)
    ).first()
    if not m:
        raise HTTPException(404,'Record not found')
    if m.archived_at is None:
        raise HTTPException(409,'Archive the maintenance request before permanently deleting it.')
    db.query(Attachment).filter(
        Attachment.customer_account_id==user.customer_account_id,
        Attachment.resource=='maintenance',
        Attachment.record_id==id
    ).delete(synchronize_session=False)
    audit(db,user,'maintenance.permanent_delete','maintenance',id)
    db.delete(m)
    commit(db)

FILE_RESOURCES={'properties':Property,'expenses':PropertyExpense,'maintenance':MaintenanceRequest}
@router.post('/files/{resource}/{id}',status_code=201)
async def upload_file(resource:Literal['properties','expenses','maintenance'],id:int,file:UploadFile=File(...),db=DB,user=UserDep):
    permission=resource;ensure(db,user,permission,'update');get(db,FILE_RESOURCES[resource],id,user)
    content=await file.read(5*1024*1024+1)
    if len(content)>5*1024*1024:raise HTTPException(413,'File size must not exceed 5 MB.')
    mime='image/png' if content.startswith(b'\x89PNG\r\n\x1a\n') else 'image/jpeg' if content.startswith(b'\xff\xd8\xff') else 'image/webp' if content[:4]==b'RIFF' and content[8:12]==b'WEBP' else 'application/pdf' if content.startswith(b'%PDF-') else None
    if not mime or (resource=='properties' and not mime.startswith('image/')):raise HTTPException(422,'Accepted files: PNG, JPEG and WebP images; PDF invoices for expenses and maintenance.')
    total=db.query(func.coalesce(func.sum(func.length(Attachment.content)),0)).filter(Attachment.customer_account_id==user.customer_account_id).scalar()
    if total+len(content)>100*1024*1024:raise HTTPException(413,'Account attachment limit reached: 100 MB.')
    filename=PurePath((file.filename or 'attachment').replace('\\','/')).name[:180]
    a=Attachment(customer_account_id=user.customer_account_id,resource=resource,record_id=id,filename=filename,content_type=mime,content=content);db.add(a);db.flush();audit(db,user,'file.create',resource,id);commit(db);return {'id':a.id,'filename':filename,'content_type':mime}

@router.get('/files/{id}')
def download_file(id:int,db=DB,user=UserDep):
    a=get(db,Attachment,id,user);ensure(db,user,a.resource);get(db,FILE_RESOURCES[a.resource],a.record_id,user)
    return Response(a.content,media_type=a.content_type,headers={'Content-Disposition':f"attachment; filename*=UTF-8''{quote(a.filename)}",'X-Content-Type-Options':'nosniff','Cache-Control':'private, no-store'})

@router.get('/files/{resource}/{id}/list')
def list_files(resource:Literal['properties','expenses','maintenance'],id:int,db=DB,user=UserDep):
    ensure(db,user,resource);get(db,FILE_RESOURCES[resource],id,user);return files(db,user,resource,id)

ReportKind=Literal['revenue','expenses','collections','overdue','contracts','properties','performance','monthly','annual']

@router.get('/reports/data')
def report(kind:ReportKind='monthly',preset:Preset='6',start:Optional[date]=None,end:Optional[date]=None,property_id:Optional[int]=None,status:Optional[str]=None,category:Optional[str]=None,db=DB,user=UserDep):
    required={'expenses':['expenses'],'collections':['payments','contracts'],'overdue':['contracts','payments'],'contracts':['contracts'],'properties':['properties']}.get(kind,['contracts','payments','expenses','properties'])
    for resource in required:ensure(db,user,resource)
    if property_id:get(db,Property,property_id,user)
    first,last=period(preset,start,end)
    cs,ps,es=portfolio(db,user,property_id)
    labels={'date':'Date','property':'Property','tenant':'Tenant','contract':'Contract','category':'Category','status':'Status','amount':'Amount','revenue':'Contractual revenue','collections':'Collections','expenses':'Expenses','net_income':'Net income','cash_net':'Net cash','outstanding':'Outstanding','start':'Start','end':'End','units':'Units','registered_units':'Detailed units','occupied':'Occupied detailed units','period':'Period','reference':'Reference'}
    rows=[]
    if kind in ('monthly','annual','revenue'):
        columns=['period','revenue','collections','expenses','net_income','cash_net']
        cursor=first.replace(month=1,day=1) if kind=='annual' else first.replace(day=1)
        while cursor<=last:
            after=date(cursor.year+1,1,1) if kind=='annual' else month_add(cursor,1)
            rows.append({'period':str(cursor.year) if kind=='annual' else cursor.strftime('%Y-%m'),**totals(cs,ps,es,max(first,cursor),min(last,after-timedelta(days=1)))})
            cursor=after
    elif kind=='expenses':
        columns=['date','property','category','amount','reference']
        rows=[{'id':e.id,'date':local_day(e.spent_at).isoformat(),'property':e.property.name if e.property else '', 'category':e.category,'amount':e.amount,'reference':e.invoice_reference or ''} for e in es if first<=local_day(e.spent_at)<=last and (not category or e.category==category)]
    elif kind=='collections':
        columns=['date','property','tenant','contract','amount','reference']
        rows=[{'id':p.id,'date':local_day(p.paid_at).isoformat(),'property':p.contract.property.name if p.contract and p.contract.property else '', 'tenant':p.contract.tenant.name if p.contract and p.contract.tenant else '', 'contract':p.contract_id,'amount':p.amount,'reference':p.transaction_code or ''} for p in ps if first<=local_day(p.paid_at)<=last]
    elif kind=='overdue':
        columns=['date','property','tenant','contract','amount','outstanding']
        paid_by_contract=payment_totals_by_contract(ps, as_of=today())
        for c in cs:
            for due in outstanding(c,paid_by_contract):
                if due['overdue'] and first<=date.fromisoformat(due['due_date'])<=last:rows.append({'date':due['due_date'],'property':due['property'],'tenant':due['tenant'],'contract':c.id,'amount':due['amount'],'outstanding':due['outstanding']})
    elif kind=='contracts':
        columns=['contract','property','tenant','start','end','status','amount']
        for c in cs:
            v=contract_view(c)
            if local_day(c.start_date)<=last and local_day(c.end_date)>=first and (not status or v['status']==status):rows.append({'contract':c.id,'property':v['property_name'],'tenant':v['tenant_name'],'start':local_day(c.start_date).isoformat(),'end':local_day(c.end_date).isoformat(),'status':v['status'],'amount':c.monthly_rent})
    else:
        columns=['property','units','registered_units','occupied'] if kind=='properties' else ['property','revenue','collections','expenses','net_income','cash_net']
        props=scope(db,Property,user,include_archived=True)
        if property_id:props=props.filter(Property.id==property_id)
        for p in props:
            units=scope(db,Unit,user,include_archived=True).filter(Unit.property_id==p.id).all()
            row={'property':p.name,'units':p.total_units,'registered_units':len(units),'occupied':sum(unit_view(db,u,user)['status']=='occupied' for u in units)}
            if kind=='performance':row.update(totals([c for c in cs if c.property_id==p.id],[pmt for pmt in ps if pmt.contract and pmt.contract.property_id==p.id],[e for e in es if e.property_id==p.id],first,last))
            rows.append(row)
    titles={'revenue':'Revenue report','expenses':'Expenses report','collections':'Collections report','overdue':'Overdue rent report','contracts':'Contracts report','properties':'Properties & units report','performance':'Property performance','monthly':'Monthly report','annual':'Annual report'}
    return {'title':titles[kind],'kind':kind,'property_name':get(db,Property,property_id,user).name if property_id else 'All properties','start':first,'end':last,'columns':[{'key':key,'label':labels[key]} for key in columns],'rows':rows,'count':len(rows),'total':rounded(sum(r.get('outstanding',r.get('amount',0)) for r in rows)) if kind in ('overdue','expenses','collections') else None,'basis':'Contractual revenue is prorated over calendar days; collections use the payment date. Overdue installments follow the monthly contract anniversary, allocating payments oldest first. Only detailed registered units have confirmed occupancy.','generated_at':datetime.utcnow()}

@router.get('/reports/export.xlsx')
def export_report(kind:ReportKind='monthly',preset:Preset='6',start:Optional[date]=None,end:Optional[date]=None,property_id:Optional[int]=None,status:Optional[str]=None,category:Optional[str]=None,language:Literal['ar','en']='en',db=DB,user=UserDep):
    result=report(kind,preset,start,end,property_id,status,category,db,user)
    columns=result['columns'];headers=[label(c['label'],language) for c in columns];rows=[[r.get(c['key'],'') for c in columns] for r in result['rows']]
    return Response(xlsx(headers,rows,rtl=language=='ar'),media_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',headers={'Content-Disposition':f'attachment; filename="WAMEED-{kind}-{result["start"]}-{result["end"]}.xlsx"','Cache-Control':'no-store'})
