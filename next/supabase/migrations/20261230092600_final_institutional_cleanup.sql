-- Final institutional clean-up: role-safe finance visibility, account balances,
-- and original Kenya-context nursing care-plan learning notes.
-- Depends on the staff appointment schema introduced in PR #39.
begin;

-- A Principal has read-only finance access through the Principal appointment.
-- The appointment is deliberately not promoted to the Accountant finance role.
create or replace function public.has_institution_finance_permission(target_institution uuid,target_permission text)
returns boolean
language sql
stable
security definer
set search_path=pg_catalog,public
as $$
  select auth.uid() is not null and (
    exists(
      select 1
      from public.institution_memberships m
      join public.institution_finance_permissions p
        on p.institution_id=m.institution_id and p.user_id=m.user_id
      where m.user_id=auth.uid()
        and m.institution_id=target_institution
        and m.status='active'
        and p.permission=target_permission
        and p.revoked_at is null
        and exists(
          select 1 from public.role_assignments r
          where r.user_id=m.user_id
            and r.institution_id=m.institution_id
            and r.role='institution_finance'
            and r.status='active'
        )
    )
    or (
      target_permission='view'
      and exists(
        select 1
        from public.institution_memberships m
        join public.institution_staff_access s
          on s.institution_id=m.institution_id and s.user_id=m.user_id
        join public.institution_finance_permissions p
          on p.institution_id=m.institution_id and p.user_id=m.user_id
        where m.user_id=auth.uid()
          and m.institution_id=target_institution
          and m.status='active'
          and s.access_profile='principal'
          and s.status='active'
          and p.permission='view'
          and p.revoked_at is null
      )
    )
  );
$$;
revoke all on function public.has_institution_finance_permission(uuid,text) from public,anon;
grant execute on function public.has_institution_finance_permission(uuid,text) to authenticated;

-- Finance permissions are created only by the Accountant appointment workflow.
-- School Administrators manage the appointment in Staff Directory, not through a
-- second finance-grant screen or by promoting an arbitrary tutor.
create or replace function public.grant_institution_finance_access(
  p_institution_id uuid,
  p_user_id uuid,
  p_permissions text[]
)
returns void
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare permission_name text;
begin
  if auth.uid() is null or not public.is_active_institution_admin(p_institution_id) then
    raise exception 'Institution administrator access required';
  end if;
  if p_user_id=auth.uid() then
    raise exception 'Administrators cannot grant finance access to themselves';
  end if;
  if not exists(
    select 1 from public.institution_memberships m
    where m.institution_id=p_institution_id
      and m.user_id=p_user_id
      and m.status='active'
  ) then
    raise exception 'Finance user must be an active institution member';
  end if;
  if not exists(
    select 1 from public.institution_staff_access a
    where a.institution_id=p_institution_id
      and a.user_id=p_user_id
      and a.access_profile='finance_officer'
      and a.status='active'
  ) then
    raise exception 'An active Accountant appointment is required';
  end if;
  if coalesce(cardinality(p_permissions),0)=0 or cardinality(p_permissions)>9 then
    raise exception 'Choose valid finance permissions';
  end if;
  if exists(
    select 1 from unnest(p_permissions) p
    where p not in ('view','record','edit_draft','approve','post','reverse','reconcile','export','manage_access')
  ) then
    raise exception 'Invalid finance permission';
  end if;
  insert into public.role_assignments(user_id,role,institution_id,status,granted_by)
    values(p_user_id,'institution_finance',p_institution_id,'active',auth.uid())
    on conflict do update set status='active',granted_by=auth.uid();
  foreach permission_name in array p_permissions loop
    insert into public.institution_finance_permissions(institution_id,user_id,permission,granted_by,revoked_at)
      values(p_institution_id,p_user_id,permission_name,auth.uid(),null)
      on conflict(institution_id,user_id,permission) do update
        set granted_by=auth.uid(),granted_at=now(),revoked_at=null;
  end loop;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
    values(auth.uid(),p_institution_id,'finance.access_granted','user',p_user_id::text,
      jsonb_build_object('permissions',to_jsonb(p_permissions),'source','accountant_appointment'));
end;
$$;
revoke all on function public.grant_institution_finance_access(uuid,uuid,text[]) from public,anon;
grant execute on function public.grant_institution_finance_access(uuid,uuid,text[]) to authenticated;

-- Return every account, including zero-activity accounts, with its posted
-- debit/credit totals and normal-side balance. No client-side ledger writes.
create or replace function public.get_institution_finance_account_balances(
  p_institution_id uuid,
  p_period_id uuid default null
)
returns table(
  account_id uuid,
  code text,
  name text,
  account_type text,
  cash_equivalent boolean,
  active boolean,
  debit_total numeric(14,2),
  credit_total numeric(14,2),
  net_balance numeric(14,2)
)
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $$
begin
  if not public.has_institution_finance_permission(p_institution_id,'view') then
    raise exception 'Institution finance view permission required';
  end if;
  if p_period_id is not null and not exists(
    select 1 from public.institution_finance_periods p
    where p.id=p_period_id and p.institution_id=p_institution_id
  ) then
    raise exception 'The selected financial period does not belong to this institution';
  end if;

  return query
  with totals as (
    select
      a.id,
      a.code,
      a.name,
      a.account_type,
      a.cash_equivalent,
      a.active,
      coalesce(sum(case when j.id is not null then l.debit else 0 end),0)::numeric(14,2) as debit_total,
      coalesce(sum(case when j.id is not null then l.credit else 0 end),0)::numeric(14,2) as credit_total
    from public.institution_finance_accounts a
    left join public.institution_finance_journal_lines l
      on l.account_id=a.id and l.institution_id=a.institution_id
    left join public.institution_finance_journals j
      on j.id=l.journal_id
      and j.institution_id=a.institution_id
      and j.status='posted'
      and (p_period_id is null or j.period_id=p_period_id)
    where a.institution_id=p_institution_id
    group by a.id,a.code,a.name,a.account_type,a.cash_equivalent,a.active
  )
  select
    t.id,
    t.code,
    t.name,
    t.account_type,
    t.cash_equivalent,
    t.active,
    t.debit_total,
    t.credit_total,
    (case
      when t.account_type in ('asset','expense') then t.debit_total-t.credit_total
      else t.credit_total-t.debit_total
    end)::numeric(14,2)
  from totals t
  order by t.code;
end;
$$;
revoke all on function public.get_institution_finance_account_balances(uuid,uuid) from public,anon;
grant execute on function public.get_institution_finance_account_balances(uuid,uuid) to authenticated;

-- Original educational content. It remains in draft until the existing
-- Global Administrator human publication review is completed.
insert into public.knowledge_library_resources (
  title,slug,summary,content_markdown,resource_type,subject,programme_level,
  catalogue_path,concepts,content_fingerprint,generation_provider,generation_model,
  privacy_check_status,source_check_status,quality_check_status,publication_status,
  publication_block_reason
)
values
(
  'Writing a Nursing Care Plan in Kenyan Clinical Training',
  'writing-a-nursing-care-plan-kenyan-clinical-training',
  'A practical guide for Kenyan diploma and degree nursing students to move from assessment findings to nursing diagnoses, measurable outcomes, interventions, rationales, implementation and evaluation, with a table template.',
  $careplan_guide$
# Writing a Nursing Care Plan in Kenyan Clinical Training

## Learning outcomes
By the end of this note, you should be able to organise patient assessment findings, formulate a supported nursing diagnosis, write measurable outcomes, select safe interventions, explain each rationale and evaluate the patient's response.

## What a nursing care plan does
A nursing care plan is an individualised written plan showing how nursing care will respond to the patient's assessed needs. It communicates priorities and planned actions to the healthcare team and supports continuity of care. It is not a copy of the medical treatment chart and it is not a list of routine procedures.

Use the nursing process:
1. **Assessment:** collect and validate subjective and objective information.
2. **Nursing diagnosis:** identify the patient's actual or potential response to a health condition.
3. **Planning:** set priorities, goals and measurable expected outcomes.
4. **Implementation:** carry out authorised interventions and document what actually happened.
5. **Evaluation:** compare the patient's response with the expected outcomes and revise the plan where necessary.

## Kenyan training and clinical-placement expectations
In Kenyan nursing training, your care plan should demonstrate sound assessment, prioritisation, nursing judgement, safe interventions, clear rationales and evaluation. The Nursing Council of Kenya's Scope of Practice and Code of Conduct and Ethics guide professional boundaries, competence, dignity, confidentiality and accountability. Your college's current care-plan form, clinical instructor's directions, facility policy and the applicable NCK requirements take precedence where formats differ.

There is not one table layout that should be assumed to replace every college or facility form. Use the headings required by your school. The table below is a practical learning layout that brings the main nursing-process elements together.

## Before you write
- Review the patient's history, presenting concerns, relevant examination findings, observations, investigations and current care plan.
- Separate **subjective data** (what the patient or caregiver reports) from **objective data** (what you observe or measure).
- Record only information you actually assessed or verified. Do not invent vital signs, investigation results or patient statements.
- Identify urgent changes and report them immediately through the facility's escalation pathway. Do not delay urgent care to complete a care-plan form.
- Protect confidentiality. Use the approved patient identifiers only in the authorised clinical record; never place identifiable patient information in a learning example or public platform.

## How to formulate the nursing diagnosis
A nursing diagnosis describes a patient response or nursing problem; it is different from the medical diagnosis. Select a problem that is supported by the assessment data and use the terminology accepted by your college or clinical placement.

Where your school teaches the problem–etiology–signs/symptoms format, structure the statement as:
- **Problem:** the nursing response or need.
- **Related to:** the relevant cause or contributing factor supported by the assessment.
- **As evidenced by:** the defining signs, symptoms or patient report.

Do not use a medical diagnosis as if it were a nursing diagnosis. Do not add an unverified cause. For a risk diagnosis, use the risk format required by your school rather than inventing defining symptoms.

## Write a measurable goal
Write the expected patient outcome, not what the nurse intends to do. Make it specific, realistic, patient-centred and time-bound. State how you will know it has been achieved. For example: "Within one hour of the agreed pain-management plan, the patient will report pain reduced to the agreed target and demonstrate improved comfort."

## Choose interventions and give a rationale for each
Interventions should respond directly to the nursing diagnosis and expected outcome. Distinguish independent nursing actions, actions requiring a prescription or authorised protocol, and collaborative actions where this is useful in your school's format. Stay within your level of training, competence, authorisation and supervision. Never treat a generic study note as permission to prescribe, administer or change treatment outside your scope.

A rationale explains why the intervention is expected to help. Write a specific reason for each intervention rather than placing one general rationale at the bottom of the table.

## Practical care-plan table

| Assessment data | Nursing diagnosis | Goal / expected outcome | Nursing interventions | Rationale | Implementation / patient response | Evaluation |
|---|---|---|---|---|---|---|
| Subjective: patient reports the problem in their own words. Objective: relevant observed or measured findings. | State one prioritised nursing problem and its supported related factors / evidence. | State the patient-centred change, measure or behaviour and a realistic time frame. | List specific actions, who will perform them, when and how often, within authorised scope. | Explain why each action addresses the problem or supports the outcome. | Record the action actually performed, date/time, relevant findings and the patient's response. | State whether the outcome was met, partly met or not met; support this with reassessment findings and the next action. |

## A simple way to organise the written plan
1. Write the assessment findings first; do not start with a copied diagnosis.
2. Identify the patient's priority nursing problem and support it with the findings.
3. Write one clear goal with an observable outcome and a time frame.
4. List practical nursing interventions that are safe, relevant and achievable.
5. Add a rationale beside every intervention.
6. During care, document the actual intervention and the patient's response.
7. Reassess and evaluate. Continue, change or escalate the plan according to the patient's condition and facility procedure.

## Common mistakes to avoid
- Writing the medical diagnosis in the nursing-diagnosis column.
- Choosing a diagnosis that is not supported by the assessment.
- Writing vague goals such as "patient will improve" without a measure or time.
- Listing interventions without rationales.
- Writing "done" before an intervention has actually been carried out.
- Copying a plan from another patient without individualising it.
- Recording a planned outcome as though it has already been achieved.
- Delaying escalation because you are completing paperwork.

## Documentation and professional responsibility
Write clearly, objectively and promptly in the authorised clinical record. Follow the facility's rules for date, time, authentication, corrections and handover. Record what you observed, what you did, who was informed and how the patient responded. Never share identifiable patient information in class notes, screenshots or public learning spaces. Seek guidance when an intervention is outside your competence or authority.

## Further reading
- Nursing Council of Kenya. *Scope of Practice for Entry Level Programmes* (2020): https://nckenya.com/wp-content/uploads/2020/08/Scope_of_Practice_For_Entry_Level_Programmes_17.08.2020.pdf
- Nursing Council of Kenya. *Code of Conduct and Ethics for Nurses and Midwives in Kenya* (2024): https://nckenya.org/wp-content/uploads/2024/05/PB-Code-of-Conduct.pdf
- Toney-Butler, T. J., & Thayer, J. M. *Nursing Process*. StatPearls / NCBI Bookshelf (updated 2023): https://www.ncbi.nlm.nih.gov/books/NBK499937/

This note is for nursing education. Follow your college's current format, your clinical instructor's guidance, facility protocols and current professional requirements.
$careplan_guide$,
  'nursing_notes',
  'Foundations of Nursing',
  'Diploma and degree nursing',
  jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Writing a Nursing Care Plan in Kenyan Clinical Training','collection','Collection 1','default_resource',true),
  ARRAY['nursing care plan','Kenya nursing education','nursing process','assessment','nursing diagnosis','SMART outcomes','interventions','rationales','implementation','evaluation']::text[],
  'nightingale-kenya-nursing-care-plan-writing-guide-v1',
  'original',
  'Nightingale''s Hub editorial',
  'pending','pending','pending','draft',
  'Original Kenyan-context learning note awaiting the existing human privacy, source-rights, educational-value and clinical-safety review.'
),
(
  'Worked Nursing Care Plan Example: Acute Post-operative Pain',
  'worked-nursing-care-plan-example-acute-post-operative-pain',
  'A fictional worked example showing how assessment findings support a nursing diagnosis, measurable outcome, interventions, rationales, implementation notes and evaluation.',
  $careplan_example$
# Worked Nursing Care Plan Example: Acute Post-operative Pain

## Learning purpose
This fictional example demonstrates how to connect assessment evidence to a nursing diagnosis, patient-centred outcome, interventions, rationales and evaluation. It is not a real patient record or a substitute for an individual assessment, prescription, facility protocol or clinical supervision.

## Fictional assessment summary
- **Subjective:** the patient says, "My wound hurts when I move."
- **Objective:** guarding around the operative area and a pain score of 7/10 using the facility-approved pain scale.
- **Priority:** assess and manage the patient's pain while checking for unexpected findings and following the prescribed post-operative plan.

## Worked care-plan table

| Assessment data | Nursing diagnosis | Goal / expected outcome | Nursing interventions | Rationale | Implementation / patient response | Evaluation |
|---|---|---|---|---|---|---|
| Patient reports pain on movement; pain score 7/10; guarding observed. | Acute pain related to tissue injury associated with surgery, as evidenced by the patient's report and guarding. | Within the agreed review period, the patient will report pain reduced to the agreed target and demonstrate improved comfort during necessary movement. | Assess the pain score, site, character, timing and aggravating factors using the approved scale; reassess as indicated. | Establishes a baseline, helps identify change and supports evaluation of the care plan. | Record the actual assessment time, score, findings and patient description. | Compare the repeat score and observed comfort with the agreed outcome. State met, partly met or not met. |
| Same assessment findings. | Same prioritised nursing diagnosis. | Same patient-centred outcome. | Assist the patient into a comfortable position and support safe movement according to the post-operative plan. | Reduces avoidable strain and supports comfort and mobility. | Record the position or assistance actually provided and the patient's response. | Record whether comfort or movement improved; revise or seek guidance if it did not. |
| Same assessment findings. | Same prioritised nursing diagnosis. | Same patient-centred outcome. | Administer prescribed pain relief only when authorised, after required identity, allergy, prescription and safety checks; monitor for the expected and unwanted effects. | Prescribed pain relief may reduce pain; safety checks and monitoring help reduce preventable harm. | Document the exact medicine and dose only as written on the valid prescription, the time given, required checks and the observed response. | Reassess within the timeframe required by the medicine, route and facility policy; report inadequate relief or adverse effects. |
| Reassessment after interventions. | Review whether the original nursing diagnosis remains current. | Patient reports pain at or below the agreed target and shows improved comfort, or a revised outcome is documented. | Reassess, communicate persistent or worsening pain, and update the plan with the responsible nurse or clinician. | Evaluation shows whether the interventions worked and whether further assessment or a change in care is needed. | Record the reassessment, communication, advice received and action actually taken. | State the outcome clearly and continue, revise or escalate according to the patient's condition and facility procedure. |

## Why this example is written this way
- The nursing diagnosis describes the patient's response (pain), not the medical or surgical diagnosis.
- The outcome describes a change for the patient, not a task for the nurse.
- Every intervention has its own rationale.
- Implementation records actual care; it does not repeat the plan as if it had already happened.
- Evaluation uses reassessment findings and leads to a decision to continue, revise or escalate.

## Safety and professional reminder
The example does not prescribe a medicine, dose, route or schedule. Follow the valid prescription, your authorised role, the facility's post-operative protocol and your clinical supervisor's direction. Escalate unexpected deterioration or pain that is severe, new or worsening. Do not copy this fictional example into a real patient's record.

## Further reading
- Nursing Council of Kenya. *Scope of Practice for Entry Level Programmes* (2020): https://nckenya.com/wp-content/uploads/2020/08/Scope_of_Practice_For_Entry_Level_Programmes_17.08.2020.pdf
- Nursing Council of Kenya. *Code of Conduct and Ethics for Nurses and Midwives in Kenya* (2024): https://nckenya.org/wp-content/uploads/2024/05/PB-Code-of-Conduct.pdf
- Toney-Butler, T. J., & Thayer, J. M. *Nursing Process*. StatPearls / NCBI Bookshelf (updated 2023): https://www.ncbi.nlm.nih.gov/books/NBK499937/
$careplan_example$,
  'nursing_notes',
  'Foundations of Nursing',
  'Diploma and degree nursing',
  jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Worked Nursing Care Plan Example: Acute Post-operative Pain','collection','Collection 1','default_resource',true),
  ARRAY['worked care plan','acute pain','nursing diagnosis','SMART outcomes','nursing interventions','rationale','evaluation']::text[],
  'nightingale-kenya-nursing-care-plan-example-acute-pain-v1',
  'original',
  'Nightingale''s Hub editorial',
  'pending','pending','pending','draft',
  'Original fictional worked example awaiting the existing human privacy, source-rights, educational-value and clinical-safety review.'
)
on conflict (content_fingerprint) do nothing;

insert into public.knowledge_resource_provenance (
  resource_id,source_kind,source_reference,source_title,source_license,
  permission_status,verification_status
)
select resource.id,
  'independently_authored',
  'https://nckenya.com/wp-content/uploads/2020/08/Scope_of_Practice_For_Entry_Level_Programmes_17.08.2020.pdf ; https://nckenya.org/wp-content/uploads/2024/05/PB-Code-of-Conduct.pdf ; https://www.ncbi.nlm.nih.gov/books/NBK499937/',
  'Nightingale''s Hub original synthesis with Nursing Council of Kenya professional references and the NCBI nursing-process overview',
  'Original independently authored educational text; referenced professional materials are cited, not reproduced.',
  'permitted',
  'verified'
from public.knowledge_library_resources resource
where resource.content_fingerprint in (
  'nightingale-kenya-nursing-care-plan-writing-guide-v1',
  'nightingale-kenya-nursing-care-plan-example-acute-pain-v1'
)
and not exists (
  select 1 from public.knowledge_resource_provenance provenance
  where provenance.resource_id=resource.id
    and provenance.source_kind='independently_authored'
    and provenance.source_reference like 'https://nckenya.com/wp-content/uploads/2020/08/Scope_of_Practice_For_Entry_Level_Programmes_17.08.2020.pdf%'
);

commit;
