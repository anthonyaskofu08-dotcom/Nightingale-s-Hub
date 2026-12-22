-- Seed additional original Foundations of Nursing notes.
-- Each resource is inserted as a draft, with verified provenance to the
-- Open RN CC BY 4.0 open educational resource and Kenyan professional guidance.
-- Idempotent by stable content_fingerprint. Existing verification workflow
-- remains responsible for privacy, source, academic and clinical safety checks.

begin;

insert into public.knowledge_library_resources (
 title, slug, summary, content_markdown, resource_type, subject, programme_level,
 catalogue_path, concepts, content_fingerprint, generation_provider, generation_model,
 privacy_check_status, source_check_status, quality_check_status, publication_status,
 publication_block_reason
)
values
(
 'The Nursing Profession, Roles and Scope of Practice',
 'foundations-nursing-profession-scope-practice',
 'An introduction to nursing as a profession, its purposes, professional roles, accountability, teamwork and the importance of practising within authorised scope and competence.',
 $note1$
# The Nursing Profession, Roles and Scope of Practice

## Learning outcomes
By the end of this note, learners should be able to explain the purpose of nursing, describe major nursing roles, distinguish accountability from delegation, and explain why practice must remain within authorised scope and demonstrated competence.

## Nursing as a profession
Nursing is a person-centred profession concerned with promoting health, preventing illness, supporting recovery, alleviating suffering and protecting dignity. Nurses work with individuals, families and communities across health promotion, disease prevention, acute care, rehabilitation, palliative care and public health. Nursing combines scientific knowledge, practical skill, ethical judgement, communication and compassionate relationships. It is not simply the completion of procedures: the nurse continually assesses human responses, identifies needs, plans care, acts safely and evaluates outcomes.

## Common professional roles
Depending on education, registration, experience and the work setting, nurses may act as direct care providers, health educators, advocates, care coordinators, leaders, mentors, researchers and members of multidisciplinary teams. The nurse helps people understand health information, supports informed choices, identifies changes in condition, communicates concerns and coordinates continuity of care. The precise responsibilities of a particular nurse depend on Kenyan law, Nursing Council of Kenya requirements, the nurse's qualifications and the employer's approved policies.

## Scope, competence and accountability
Scope of practice describes the professional activities a nurse is educated, authorised and competent to perform. A task being requested by another person does not automatically make it appropriate for a nurse to perform. Before undertaking an activity, consider whether it is legally and professionally authorised, whether you have the required knowledge and skill, whether the environment and equipment are suitable, and whether supervision is required. If uncertain or not competent, pause, explain the concern, seek guidance and arrange safe escalation.

Accountability means being answerable for one's decisions, actions, omissions and professional conduct. Delegation does not remove the need to use judgement, communicate clearly, select an appropriate person and provide suitable supervision. A nurse must not misrepresent competence or document care that was not provided.

## Teamwork and continuing development
Safe care depends on respectful collaboration with patients, families and other professionals. Share relevant information through approved channels, clarify responsibilities and close communication loops. Maintain competence through reflection, feedback, supervised practice and continuing professional development. Follow current Kenyan professional requirements rather than relying on practices learned in another jurisdiction.

## Revision points
- Nursing promotes health, prevents illness, restores health and alleviates suffering.
- Professional roles include caregiver, educator, advocate, coordinator, leader and mentor.
- Scope depends on authorisation, education, competence and context.
- Nurses remain accountable for their own practice.
- Seek supervision and escalate when a task is outside competence or authority.

## Check your understanding
1. Explain why nursing is more than performing procedures.
2. Give four roles a nurse may perform in a healthcare team.
3. What should a nurse do when asked to perform a task outside their competence?
4. Explain why delegation does not remove accountability.

## Further reading and attribution
This original learning note is informed by the Open RN, *Nursing Fundamentals*, 2nd edition (2024), licensed CC BY 4.0, and the Nursing Council of Kenya, *Code of Conduct and Ethics for Nurses and Midwives in Kenya*, Policy Brief No. 001/2024. The Kenyan code and current applicable law, standards and institutional policy take precedence.
$note1$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','The Nursing Profession, Roles and Scope of Practice','collection','Collection 1','default_resource',true),
 ARRAY['nursing profession', 'scope of practice', 'professional accountability', 'teamwork', 'evidence-based practice']::text[],
 'nightingale-default-foundations-nursing-profession-scope-practice-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Ethics, Patient Rights, Consent and Confidentiality',
 'foundations-nursing-ethics-rights-consent-confidentiality',
 'Core ethical principles for nursing practice, respect for autonomy and dignity, informed consent, privacy, confidentiality, professional boundaries and ethical escalation.',
 $note2$
# Ethics, Patient Rights, Consent and Confidentiality

## Learning outcomes
Learners should be able to describe key ethical principles, explain the purpose of informed consent, identify confidentiality risks and outline a safe response to an ethical concern.

## Ethical foundations
Ethical nursing practice places the person receiving care at the centre of decisions. Common principles include autonomy (respecting a person's right to make informed choices), beneficence (acting to benefit the person), non-maleficence (avoiding preventable harm), justice (fairness), dignity, veracity (truthfulness), fidelity (keeping appropriate commitments) and accountability. These principles may come into tension. A nurse should identify the concern, gather relevant facts, communicate respectfully and seek senior or ethics guidance when needed rather than making unsupported assumptions.

## Rights, dignity and participation
People should be treated respectfully without discrimination, humiliation or unnecessary exposure. Explain care in language the person can understand, invite questions, consider communication needs and cultural context, and involve the person in decisions to the extent possible. Privacy includes protecting the body during examination and procedures and discussing personal information only in suitable settings. Family involvement should respect the person's wishes and applicable law.

## Informed consent
Consent is a process of communication, not merely a signature. The person should receive understandable information about the proposed intervention, its purpose, material benefits and risks, reasonable alternatives and the option to decline, as appropriate to the situation. The person must have decision-making capacity for the decision at hand and be free from coercion. The nurse should work within their role: explain aspects they are authorised and competent to explain, check understanding, identify unanswered questions and refer to the responsible clinician. Follow applicable Kenyan law and facility policy for minors, emergencies, impaired capacity and substitute decision-making. Do not assume that silence or family pressure equals consent.

## Confidentiality and information handling
Protect records, conversations, screens, passwords and verbal handovers. Share information only with authorised people who need it for legitimate care or another lawful purpose. Avoid discussing identifiable cases in public areas, social media or personal messaging channels. Use approved systems, verify recipients and secure printed material. Confidentiality is not absolute where disclosure is required or permitted by law to protect safety; consult a supervisor and follow the authorised process rather than disclosing casually.

## Professional boundaries and ethical concerns
Maintain a therapeutic relationship. Do not exploit trust, accept inappropriate benefits, disclose personal information unnecessarily or use patient relationships for private gain. If you witness unsafe, discriminatory or abusive conduct, protect immediate safety, document objectively and report through the designated channel. Seek help when personal beliefs or conflicts affect care.

## Revision points
Autonomy, beneficence, non-maleficence and justice guide ethical decisions. Consent requires understandable information and voluntary agreement. Confidentiality requires careful, lawful information sharing. Respect, boundaries and accountability apply in every setting.

## Review questions
1. Distinguish autonomy from beneficence.
2. Why is consent more than obtaining a signature?
3. Give three ways confidential information can be exposed unintentionally.
4. What should a student nurse do when they observe unsafe or abusive practice?

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0, and the Nursing Council of Kenya, *Code of Conduct and Ethics for Nurses and Midwives in Kenya*, Policy Brief No. 001/2024. Follow current Kenyan law, NCK requirements and facility policy.
$note2$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Ethics, Patient Rights, Consent and Confidentiality','collection','Collection 1','default_resource',true),
 ARRAY['nursing ethics', 'autonomy', 'beneficence', 'non-maleficence', 'justice', 'informed consent', 'confidentiality', 'professional boundaries']::text[],
 'nightingale-default-foundations-nursing-ethics-rights-consent-confidentiality-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Therapeutic Communication and Nurse–Patient Relationships',
 'foundations-nursing-communication-therapeutic-relationships',
 'Principles of therapeutic communication, active listening, empathy, non-verbal communication, culturally respectful interaction and structured clinical handover.',
 $note3$
# Therapeutic Communication and Nurse–Patient Relationships

## Learning outcomes
Explain the purpose of therapeutic communication, demonstrate active listening, identify communication barriers and organise a concise clinical handover.

## Why communication matters
Communication is a clinical skill. It helps the nurse understand a person's concerns, obtain accurate assessment information, explain care, support informed decisions and coordinate action with the healthcare team. Poor communication can lead to missed symptoms, misunderstanding, duplicated work, delayed escalation and unsafe transitions. Communication should be respectful, accurate, timely, understandable and appropriate to the person's language, hearing, vision, cognition and emotional state.

## Therapeutic communication
A therapeutic relationship is purposeful and focused on the person's health needs. Begin by introducing yourself and your role, confirming how the person wishes to be addressed and explaining why you are speaking with them. Use open questions to invite the person's story, then focused questions to clarify details. Active listening includes allowing time, avoiding unnecessary interruption, observing non-verbal cues and checking that you understood correctly. Empathy acknowledges feelings without making assumptions. Silence can provide space for a person to think or express emotion.

Avoid false reassurance, judgement, arguing, blame, excessive personal disclosure, leading questions and unexplained medical jargon. Instead of saying “You should not worry,” acknowledge the concern and ask what the person is most worried about. Use teach-back: invite the person to explain in their own words what they understood. Arrange an interpreter or other communication support when needed; do not rely on a child to interpret sensitive clinical information when an appropriate service is available.

## Non-verbal and culturally respectful communication
Facial expression, posture, tone, pace, eye contact and personal space influence meaning. Their interpretation varies between individuals and cultures. Do not assume that a person's eye contact, silence or expression has one universal meaning. Ask respectfully about preferences, preserve privacy and adapt communication to the situation.

## Team communication and handover
Handover transfers responsibility and information. A structured format such as ISBAR can help:
- **I – Identify/Introduction:** identify yourself, role and the person concerned using approved identifiers.
- **S – Situation:** state the immediate issue or reason for communication.
- **B – Background:** provide relevant history and context.
- **A – Assessment:** report current findings and your concern.
- **R – Recommendation/Request:** state what action or review is needed.
Use read-back or closed-loop communication for critical instructions. Document significant communication and actions in the approved record.

## Revision points
Use active listening, empathy, plain language, privacy, teach-back and structured handover. Escalate urgent concerns clearly and promptly. Never substitute informal messaging for approved clinical communication.

## Review questions
1. Give four features of active listening.
2. What is teach-back and why is it useful?
3. Outline the ISBAR structure.
4. Name three communication barriers and one way to address each.

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0, and WHO, *Patient Safety Curriculum Guide: Multi-professional Edition*.
$note3$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Therapeutic Communication and Nurse–Patient Relationships','collection','Collection 1','default_resource',true),
 ARRAY['therapeutic communication', 'active listening', 'empathy', 'cultural humility', 'ISBAR', 'handover', 'patient education']::text[],
 'nightingale-default-foundations-nursing-communication-therapeutic-relationships-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'The Nursing Process and Clinical Reasoning',
 'foundations-nursing-process-clinical-reasoning-care-planning',
 'A structured guide to assessment, nursing judgement, planning, implementation and evaluation, including person-centred goals and care-plan review.',
 $note4$
# The Nursing Process and Clinical Reasoning

## Learning outcomes
Describe the five stages of the nursing process, distinguish subjective from objective data, formulate person-centred goals and explain how evaluation guides ongoing care.

## The nursing process
The nursing process is a systematic, cyclical framework for organising nursing care. Its five commonly taught stages are assessment, diagnosis or nursing judgement, planning, implementation and evaluation. The stages are connected rather than a rigid one-way checklist. New information may require reassessment and revision of the plan.

## 1. Assessment
Assessment involves collecting relevant information about the person's health, needs, strengths, preferences and environment. Subjective data are what the person or an appropriate informant reports, such as pain or nausea. Objective data are observable or measurable findings, such as appearance, behaviour, examination findings and recorded measurements. Use appropriate questions, observation, physical assessment, records and approved tools. Check the accuracy, relevance and timing of information. Validate unexpected or inconsistent findings and report urgent concerns.

## 2. Nursing diagnosis or clinical judgement
Interpret assessment findings to identify human responses, risks, strengths and needs that nursing care can address. A medical diagnosis identifies a disease or condition; a nursing diagnosis or nursing judgement focuses on the person's response and care needs. Use the terminology and classification system taught by the programme and approved by the institution. Do not invent a diagnosis from one isolated finding. Consider related factors, supporting evidence and the person's own priorities.

## 3. Planning
Prioritise needs with attention to immediate safety, physiological stability, patient preferences and available resources. Set outcomes that are specific, measurable, achievable, relevant and time-bound where appropriate. Goals should be meaningful to the person and should describe an observable outcome rather than simply listing a nursing task. Select interventions supported by evidence, within scope and consistent with the care setting's policies.

## 4. Implementation
Carry out planned interventions safely, explain actions, obtain consent as required, maintain privacy and use appropriate infection prevention practices. Coordinate with the team and document what was actually done. If an intervention cannot be completed, record the reason and communicate the issue.

## 5. Evaluation
Compare the person's response with the expected outcomes. Decide whether the goal was met, partly met or not met. Continue, modify or discontinue aspects of the plan according to findings and authorised decisions. Evaluation is not simply recording that an intervention occurred; it asks whether it helped.

## Care planning and critical thinking
A care plan should connect assessment evidence, the identified nursing problem, a person-centred outcome, planned interventions and evaluation. Avoid generic plans that do not reflect the person. Clinical reasoning includes recognising cues, analysing information, prioritising, taking action and reflecting on outcomes.

## Review questions
1. List the five stages of the nursing process.
2. Differentiate subjective and objective data with examples.
3. Write one measurable outcome for a person who needs support with mobility.
4. Explain why evaluation may lead to reassessment.

## Further reading and attribution
Adapted and independently rewritten from concepts in Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0; see also NCBI Bookshelf, “Nursing Process” chapter.
$note4$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','The Nursing Process and Clinical Reasoning','collection','Collection 1','default_resource',true),
 ARRAY['nursing process', 'assessment', 'nursing diagnosis', 'planning', 'implementation', 'evaluation', 'clinical reasoning']::text[],
 'nightingale-default-foundations-nursing-process-clinical-reasoning-care-planning-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Health Assessment and Vital Signs',
 'foundations-nursing-health-assessment-vital-signs',
 'An introduction to systematic health assessment, history taking, general survey, vital-sign measurement principles, validation of findings and escalation.',
 $note5$
# Health Assessment and Vital Signs

## Learning outcomes
Explain the purpose of nursing assessment, distinguish subjective and objective findings, describe the general principles of measuring vital signs and identify when findings require prompt review.

## Purpose of assessment
Health assessment gathers information to understand a person's current condition, identify needs, establish a baseline, recognise change and evaluate care. It combines health history, observation, physical examination, available records and information from appropriate caregivers. Obtain consent, explain the process, provide privacy, use respectful language and adapt the assessment to the person's age, condition, communication needs and setting.

## Health history and general survey
A health history may include the presenting concern, history of the current problem, past health and surgical history, medicines, allergies, family and social history, functional ability and the person's goals. Ask open questions first, then clarify chronology, severity, context and associated symptoms. Avoid leading questions. A general survey considers overall appearance, behaviour, level of comfort, mobility, speech, visible distress and interaction. Compare findings with the person's usual state when known.

## Vital signs
Commonly monitored vital signs include temperature, pulse, respiratory rate, blood pressure, oxygen saturation and pain assessment. These measurements provide information about physiological function but do not replace a full assessment. Use equipment that is appropriate, maintained and correctly sized. Explain the procedure, position the person appropriately, follow the device or facility technique, record the result with units and time, and document relevant factors that may affect interpretation.

Pulse assessment may include rate, rhythm and strength at the appropriate site. Respiratory assessment includes observing rate, rhythm, depth, effort and signs of distress; avoid changing the person's breathing pattern unnecessarily during observation. Blood pressure measurement depends on suitable cuff size, correct positioning, rest where feasible and following the approved method. Temperature varies with measurement site and device. Oxygen saturation is affected by circulation, movement, temperature, nail products and other factors; interpret it alongside the person's appearance and respiratory status.

## Interpretation and escalation
Interpret measurements in context, using age-appropriate reference ranges, baseline, symptoms, trends and local escalation protocols. Do not rely on one number in isolation or use a threshold from an unrelated population. Repeat a measurement when technique or equipment may have affected the result, but do not delay urgent escalation when the person appears acutely unwell. Report unexpected findings promptly to the supervising clinician and document the measurement, context, action and response.

## Revision points
Assessment is continuous. Technique, equipment, context and trends matter. A normal-looking measurement does not rule out serious illness, and clinical concern must be escalated.

## Review questions
1. Distinguish subjective from objective assessment data.
2. Name six commonly monitored vital-sign or comfort observations.
3. Give four factors that can affect the accuracy of a measurement.
4. Why should a nurse assess the person rather than interpret a number alone?

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Skills*, 2nd edition (2023), CC BY 4.0, especially its general survey, health history and vital-sign assessment material. Use current Kenyan and facility escalation guidance.
$note5$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Health Assessment and Vital Signs','collection','Collection 1','default_resource',true),
 ARRAY['health assessment', 'subjective data', 'objective data', 'vital signs', 'baseline', 'observation', 'escalation']::text[],
 'nightingale-default-foundations-nursing-health-assessment-vital-signs-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Patient Safety, Risk Management and Quality Improvement',
 'foundations-nursing-patient-safety-risk-management',
 'Core patient-safety concepts, hazard recognition, incident reporting, falls and pressure injury risk awareness, safe identification and learning from errors.',
 $note6$
# Patient Safety, Risk Management and Quality Improvement

## Learning outcomes
Describe patient safety, identify common sources of preventable harm, explain the purpose of incident reporting and outline how teams use improvement methods.

## Patient safety
Patient safety is the reduction of risk of unnecessary harm associated with healthcare to an acceptable minimum. Safety is created by systems as well as individual actions. Human factors such as workload, interruptions, fatigue, unclear instructions, poor equipment design and inadequate staffing can influence performance. A just learning culture encourages staff to report hazards and near misses so that systems can improve, while maintaining accountability for reckless or intentional unsafe conduct.

## Recognising hazards
Risks may arise from patient identification errors, communication failures, medicines, procedures, falls, pressure injury, infection, equipment, environmental hazards and delayed escalation. Nurses should remain alert to changes in a person's condition, clutter, wet floors, poorly positioned equipment, missing labels, damaged devices and incomplete handovers. Use approved patient identifiers and never rely solely on bed or room number. Follow local processes for specimen labelling, procedures and medication checks.

## Preventing harm
Use structured assessment and care planning. Explain safety measures to patients and families and involve them in decisions. Keep frequently used items accessible, ensure the call system is reachable where available, support safe mobility and use prescribed aids. Do not apply restraints or restrictive measures casually; follow law, policy, authorisation and least-restrictive principles. Check equipment before use and report defects. Escalate deterioration promptly through the facility's early-warning or emergency response pathway. The exact escalation criteria must come from current local policy.

## Incident and near-miss reporting
An incident report is a structured way to record an event, hazard or near miss for safety learning. It does not replace the clinical record. First attend to immediate patient needs, notify the responsible clinician, preserve relevant information and report through the approved system. Document clinical facts objectively in the patient record according to policy. Avoid blame, speculation or altering records. Reporting should support analysis of contributing factors and prevention of recurrence.

## Quality improvement
Quality improvement uses data and teamwork to make care safer and more effective. Teams may identify a problem, measure current performance, test a small change, study results and adapt the approach. Examples include improving completeness of handover, availability of hand hygiene supplies or timely documentation. Use reliable measures and include patient perspectives.

## Review questions
1. Explain why patient safety depends on systems as well as individual behaviour.
2. Give five hazards a nurse should recognise.
3. Differentiate an incident report from a clinical record.
4. Describe how a near-miss report can prevent future harm.

## Further reading and attribution
Original synthesis informed by WHO, *Patient Safety Curriculum Guide: Multi-professional Edition*, and Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0.
$note6$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Patient Safety, Risk Management and Quality Improvement','collection','Collection 1','default_resource',true),
 ARRAY['patient safety', 'risk assessment', 'incident reporting', 'falls prevention', 'quality improvement', 'human factors', 'safe identification']::text[],
 'nightingale-default-foundations-nursing-patient-safety-risk-management-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Nursing Documentation, Record Keeping and Clinical Handover',
 'foundations-nursing-documentation-record-keeping-handover',
 'Principles of accurate, timely, objective and confidential nursing documentation, correction of errors, structured handover and continuity of care.',
 $note7$
# Nursing Documentation, Record Keeping and Clinical Handover

## Learning outcomes
Explain the purposes of nursing documentation, identify qualities of a good entry, describe safe correction practices and outline structured handover.

## Purpose of documentation
The clinical record communicates the person's condition, care provided, decisions, response and plan. It supports continuity between shifts and services, professional accountability, quality improvement, audit, education and lawful review. Documentation is part of care, not an optional task to complete from memory later. Record relevant information as soon as practicable in the approved system.

## Qualities of a good entry
Entries should be accurate, clear, factual, relevant, complete, timely and attributable to the person who made them. Include date and time according to the system, assessment findings, care and interventions actually provided, the person's response, education, communication, escalation and follow-up plan where relevant. Distinguish what the person reported from what you observed. Use approved terminology and abbreviations only. Avoid vague phrases such as “doing fine” when specific observations are available. Do not document assumptions, insults or unsupported conclusions.

## Corrections and late entries
Never erase, conceal, backdate or falsify a record. If an error occurs, use the approved correction process so the original entry and correction remain traceable. Late entries should be clearly identified and dated and timed according to policy. Never record an intervention before it has occurred or sign for another person's work. If a system is unavailable, follow the downtime documentation procedure and enter information into the official record as instructed when service returns.

## Confidentiality and digital records
Access only records needed for legitimate work. Protect passwords, log out of shared devices, position screens to prevent casual viewing and avoid storing patient information on personal devices or unapproved messaging platforms. Verify the recipient before sending information. Follow Kenyan data-protection requirements, professional rules and facility policy.

## Clinical handover
Handover is a safety-critical transfer of information and responsibility. Use the facility's approved format. ISBAR can structure the message: identify, situation, background, assessment and recommendation/request. Include immediate risks, changes, pending tests or actions, relevant precautions, medicines or devices as appropriate to the role, and who is responsible for follow-up. Allow questions, confirm understanding and use read-back for critical instructions.

## Revision points
Document facts, actions and responses promptly. Protect confidentiality. Correct errors transparently. Handover must be structured, relevant and closed-loop.

## Review questions
1. List five characteristics of good nursing documentation.
2. Why should a nurse distinguish reported symptoms from observed findings?
3. What should be done when an incorrect entry is made?
4. Outline ISBAR and explain why handover is safety-critical.

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0; Nursing Council of Kenya, *Policy Brief No. 001/2025: Documentation of Care in Nursing and Midwifery*; and the NCK Code of Conduct and Ethics (2024).
$note7$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Nursing Documentation, Record Keeping and Clinical Handover','collection','Collection 1','default_resource',true),
 ARRAY['nursing documentation', 'clinical records', 'confidentiality', 'handover', 'ISBAR', 'accountability', 'continuity of care']::text[],
 'nightingale-default-foundations-nursing-documentation-record-keeping-handover-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Personal Hygiene, Comfort, Sleep and Rest',
 'foundations-nursing-personal-hygiene-comfort-sleep',
 'Principles of person-centred hygiene care, privacy, oral care, skin observation, comfort measures, sleep promotion and safe assistance with daily living.',
 $note8$
# Personal Hygiene, Comfort, Sleep and Rest

## Learning outcomes
Explain why hygiene is part of holistic nursing care, plan assistance according to individual ability, identify skin and oral health concerns and describe ways to promote comfort and rest.

## Person-centred hygiene
Personal hygiene supports comfort, dignity, skin health, social wellbeing and infection prevention. Needs differ according to age, culture, beliefs, disability, health condition, mobility and personal preference. Ask how the person normally performs hygiene and what assistance they want. Encourage independence where safe rather than taking over tasks unnecessarily. Explain care, obtain consent, close curtains or doors, expose only the area being washed and keep the person warm.

## Planning and providing care
Before assisting, assess mobility, pain, fatigue, cognition, skin condition, lines or devices, falls risk and any precautions. Gather supplies and organise the environment to reduce interruptions. Follow safe moving and handling principles and use help or equipment when needed. Clean from cleaner areas towards more contaminated areas and use separate clean materials as appropriate. Change water and materials when soiled. Dry skin gently, paying attention to folds, and apply approved skin-care products according to policy. Do not vigorously rub fragile skin.

## Oral care
Oral care supports comfort, communication, nutrition and oral health. Assess the mouth for dryness, lesions, bleeding, pain, dentures and ability to swallow. Provide or assist with tooth and denture cleaning using appropriate equipment. For a person with swallowing difficulty or reduced consciousness, use the facility's approved aspiration-risk oral-care method and seek supervision; do not pour fluid into the mouth. Report unexpected oral changes, pain, bleeding or inability to maintain oral intake.

## Comfort, sleep and rest
Comfort includes physical, emotional, social, cultural and spiritual dimensions. Ask the person what helps them feel comfortable. Consider positioning, temperature, clean bedding, noise, lighting, toileting needs, pain, anxiety and interruptions. Support usual sleep routines where possible and coordinate care to avoid unnecessary disturbance. Encourage a calm environment and explain unavoidable overnight observations. Persistent sleep disturbance may reflect pain, breathlessness, medication effects, anxiety or another problem and should be assessed and reported.

## Safety and documentation
Maintain privacy, check water temperature safely, avoid leaving a person at risk unattended and use safe footwear and call systems according to policy. Document assistance provided, the person's participation, relevant skin or oral findings, comfort concerns and actions taken.

## Review questions
1. How can a nurse preserve dignity during bed bathing?
2. Why should hygiene care promote independence?
3. What precautions are important when providing oral care to a person with swallowing difficulty?
4. Name five factors that can interfere with sleep in a healthcare setting.

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0.
$note8$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Personal Hygiene, Comfort, Sleep and Rest','collection','Collection 1','default_resource',true),
 ARRAY['personal hygiene', 'oral care', 'skin integrity', 'comfort', 'sleep', 'activities of daily living', 'dignity']::text[],
 'nightingale-default-foundations-nursing-personal-hygiene-comfort-sleep-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Mobility, Positioning and Pressure Injury Prevention',
 'foundations-nursing-mobility-positioning-pressure-injury',
 'Principles of safe movement, body mechanics, mobility assessment, positioning, assistive devices and prevention of pressure-related skin damage.',
 $note9$
# Mobility, Positioning and Pressure Injury Prevention

## Learning outcomes
Explain the benefits of mobility, assess factors that affect safe movement, describe basic positioning principles and identify ways to reduce pressure injury risk.

## Why mobility matters
Movement supports circulation, respiratory function, muscle strength, joint flexibility, bowel function, independence and psychological wellbeing. Illness, pain, weakness, surgery, neurological changes, fatigue, fear and unfamiliar environments may limit mobility. Prolonged immobility can contribute to deconditioning, falls during unsafe attempts to mobilise, pressure-related skin damage, joint stiffness, constipation and respiratory complications.

## Mobility assessment and planning
Assess usual function, current strength, balance, coordination, pain, dizziness, cognition, footwear, mobility aids, lines and devices, weight-bearing instructions and environmental hazards. Ask about the person's goals and previous falls. Follow the care plan and local mobility-assistance protocol. Explain the activity, obtain consent, ensure appropriate footwear and clear the route. Use a suitable aid and the required number of trained helpers. Do not attempt a lift beyond your training or available equipment. Mechanical lifting devices require competency and facility procedure.

## Safe positioning and body mechanics
Use a stable base of support, keep the load close, avoid twisting while lifting and use approved equipment rather than relying on physical strength. Adjust bed height where possible and protect lines, tubes and the person's limbs. Positioning should support breathing, comfort, alignment, skin protection and any clinical restrictions. Reassess comfort and safety after repositioning. Never assume one position is suitable for every person or condition.

## Pressure injury prevention
Pressure injuries are localised damage to skin and/or underlying tissue, commonly over bony areas or beneath devices, associated with pressure or pressure combined with shear. Risk is influenced by immobility, reduced sensation, moisture, poor nutrition, perfusion problems and medical devices. Inspect skin according to policy, paying attention to pressure points and device contact areas. Keep skin clean and manage moisture. Use pressure-redistributing surfaces and repositioning plans based on individual assessment and current facility guidance. Support nutrition and hydration assessment. Do not massage persistent redness or damaged tissue. Report new skin changes promptly.

## Evaluation and documentation
Record mobility ability, assistance and equipment used, tolerance, symptoms, skin observations, repositioning and referrals. Reassess after changes in condition. Include the person's preferences and explain prevention measures.

## Review questions
1. List four consequences of prolonged immobility.
2. What factors should be assessed before assisting a person to mobilise?
3. Explain pressure and shear in pressure injury development.
4. Give five prevention measures that may be included in an individual plan.

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0. Follow current facility pressure injury prevention and moving-and-handling protocols.
$note9$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Mobility, Positioning and Pressure Injury Prevention','collection','Collection 1','default_resource',true),
 ARRAY['mobility', 'body mechanics', 'positioning', 'falls risk', 'pressure injury', 'skin assessment', 'assistive devices']::text[],
 'nightingale-default-foundations-nursing-mobility-positioning-pressure-injury-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Nutrition, Hydration and Assistance with Feeding',
 'foundations-nursing-nutrition-hydration-feeding',
 'Foundations of nutritional and hydration assessment, factors affecting intake, safe feeding assistance, intake monitoring and escalation of concerns.',
 $note10$
# Nutrition, Hydration and Assistance with Feeding

## Learning outcomes
Describe the role of nutrition and hydration in health, identify factors affecting intake, outline safe feeding assistance and explain when concerns should be escalated.

## Importance of nutrition and hydration
Adequate nutrition and fluid intake support energy, tissue repair, immune function, cognition, temperature regulation and normal body processes. Needs vary with age, growth, pregnancy, activity, illness, medicines, cultural food practices and individual conditions. Inadequate intake may contribute to weakness, delayed healing, dehydration, weight changes and reduced ability to participate in care.

## Assessment
Ask about usual diet, appetite, food preferences, allergies or intolerances, access to food, cultural or religious practices, chewing or swallowing difficulty, nausea, vomiting, bowel pattern and recent changes in weight or intake. Observe the person's ability to sit, hold utensils, open packages and feed themselves. Review prescribed dietary plans and referrals. Use approved screening tools where trained. Do not label a person malnourished from appearance alone; report concerns for appropriate assessment.

## Supporting safe intake
Promote independence and dignity. Provide hand hygiene, a clean environment, suitable positioning and needed assistance. Confirm the correct meal or prescribed diet using the facility's identification process. Ensure the person is sufficiently alert and positioned according to the swallowing plan. Check that dentures, glasses or hearing aids are available if they support eating. Offer manageable amounts, allow time and observe for coughing, choking, wet voice, breathlessness or fatigue. Stop feeding and seek help if swallowing safety is in doubt. Do not alter food texture or fluid thickness unless this is part of an authorised plan.

## Hydration and monitoring
Offer fluids in accordance with the person's plan, preferences and any fluid restrictions. Monitor intake and output when prescribed or clinically indicated, using the approved chart and units. Report reduced intake, persistent vomiting or diarrhoea, inability to swallow, signs of dehydration, sudden changes in urine output or other concerning findings. Fluid requirements and restrictions are individual; do not apply a universal target without considering the clinical plan.

## Multidisciplinary care
Dietitians, speech and language therapists, clinicians and nurses may work together to address nutrition and swallowing needs. Refer according to local pathways. Food insecurity and social circumstances may affect intake and should be approached without stigma.

## Review questions
1. Name five factors that can affect nutritional intake.
2. What observations may indicate swallowing difficulty?
3. Why must nurses follow an authorised texture or fluid plan?
4. Explain how intake and output records support assessment.

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0. Follow current Kenyan dietary guidance and individual clinical orders.
$note10$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Nutrition, Hydration and Assistance with Feeding','collection','Collection 1','default_resource',true),
 ARRAY['nutrition', 'hydration', 'dietary assessment', 'feeding assistance', 'swallowing', 'intake and output', 'malnutrition']::text[],
 'nightingale-default-foundations-nursing-nutrition-hydration-feeding-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Urinary and Bowel Elimination: Nursing Assessment and Support',
 'foundations-nursing-urinary-bowel-elimination',
 'Assessment of elimination patterns, privacy and dignity, constipation and urinary concern recognition, specimen considerations and safe nursing support.',
 $note11$
# Urinary and Bowel Elimination: Nursing Assessment and Support

## Learning outcomes
Describe normal individual variation in elimination, gather a focused history, support privacy and dignity and recognise changes that need clinical review.

## Understanding elimination
Urinary and bowel elimination remove waste and are influenced by fluid intake, diet, mobility, medicines, age, illness, environment and personal routines. Patterns vary between individuals. A change from a person's usual pattern may be more important than comparison with a single assumed norm. Embarrassment, limited toilet access, immobility, pain and lack of privacy can affect elimination.

## Assessment
Ask respectfully about usual frequency and pattern, urgency, pain, difficulty starting, incomplete emptying, leakage, stool consistency, straining, abdominal discomfort, blood, recent changes and relevant medicines. Clarify fluid and food intake, mobility, continence products and the person's preferences. Observe relevant findings within the nurse's role and document objectively. Use approved charts when monitoring is indicated. Avoid dismissing symptoms as simply ageing or embarrassment.

## Supporting urinary elimination
Provide timely toilet access, privacy, safe transfers and suitable assistance. Encourage usual routines and appropriate hydration when not restricted. Maintain skin care for people experiencing incontinence and use products according to policy. Report new pain, blood in urine, inability to pass urine, significant changes in output, fever with urinary symptoms or other concerning changes promptly. Catheter care and specimen collection require training, aseptic practice and adherence to current policy; use a catheter only when indicated and authorised.

## Supporting bowel elimination
Encourage privacy, mobility as appropriate, dietary fibre and fluids consistent with the person's plan. Respond promptly to the urge to defecate and provide safe positioning. Assess stool pattern and symptoms such as constipation, diarrhoea, abdominal pain, vomiting or blood. Sudden or severe symptoms, suspected obstruction, significant bleeding or systemic illness require prompt clinical review. Do not independently start laxatives, enemas or other treatment outside authorised protocols.

## Specimens and documentation
When a specimen is requested, confirm the order, identify the person using approved identifiers, explain the process, collect using the correct container and technique, label at the point of collection and transport according to laboratory policy. Record relevant observations, assistance, output when measured, specimen collection and escalation. Protect privacy and confidentiality.

## Review questions
1. Why is a person's usual elimination pattern important?
2. List four questions that may be included in a focused elimination history.
3. What changes require prompt clinical review?
4. Why must specimens be labelled at the point of collection?

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Fundamentals* and *Nursing Skills*, CC BY 4.0. Follow current local specimen and catheter-care protocols.
$note11$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Urinary and Bowel Elimination: Nursing Assessment and Support','collection','Collection 1','default_resource',true),
 ARRAY['urinary elimination', 'bowel elimination', 'continence', 'constipation', 'urinary retention', 'intake output', 'specimen collection']::text[],
 'nightingale-default-foundations-nursing-urinary-bowel-elimination-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Pain Assessment and Non-pharmacological Comfort Measures',
 'foundations-nursing-pain-assessment-comfort',
 'A person-centred approach to pain assessment, communication, functional impact, reassessment, documentation and safe non-drug comfort support.',
 $note12$
# Pain Assessment and Non-pharmacological Comfort Measures

## Learning outcomes
Explain why pain is individual, conduct a structured pain assessment, identify barriers to reporting and describe safe comfort measures and reassessment.

## Understanding pain
Pain is a personal sensory and emotional experience associated with, or resembling that associated with, actual or potential tissue damage. It is influenced by biological, psychological, social and cultural factors. A person's report is important and should be taken seriously. The absence of visible distress does not prove that pain is absent. Some people may have difficulty communicating because of age, cognition, language, sedation or critical illness; use an appropriate validated observational tool and seek senior guidance.

## Pain assessment
Ask the person to describe the pain in their own words. Explore location, onset, duration, character, severity using an appropriate scale, pattern, triggers, relieving factors and effect on sleep, movement, mood and daily activities. Ask about associated symptoms and previous strategies. Use the same suitable scale when reassessing to support comparison. Consider the person's communication abilities and preferences. Do not assume that people with the same diagnosis experience the same pain.

## Comfort measures
Non-pharmacological measures may complement an authorised treatment plan. Depending on the person's condition and preferences, these can include repositioning, support of an affected area, relaxation, paced breathing, distraction, a calm environment, heat or cold only when appropriate and authorised, gentle activity or rest, and emotional support. Check for contraindications and skin or sensation risks before applying physical measures. Do not delay urgent assessment or prescribed treatment by relying on comfort techniques alone.

## Medicines and escalation
Medication selection, dose, route and timing must follow a valid prescription or authorised protocol and the nurse's scope. Check identity, allergies, relevant observations, medicine rights and monitoring requirements according to policy. Do not independently recommend or alter medication. Report severe, new, unexplained or rapidly worsening pain, pain with concerning associated symptoms, inadequate relief or adverse effects promptly.

## Reassessment and documentation
Reassess after an intervention at the interval appropriate to the intervention and local policy. Record the assessment, scale used, intervention, person's response, adverse effects, communication and follow-up plan. If pain remains uncontrolled, escalate rather than repeatedly documenting the same score without action.

## Review questions
1. Why is self-report important in pain assessment?
2. List six features to explore when assessing pain.
3. Give four non-pharmacological comfort measures and one safety consideration for each.
4. Why must pain be reassessed after intervention?

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Fundamentals*, 2nd edition (2024), CC BY 4.0. Follow current facility pain assessment and medication policies.
$note12$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Pain Assessment and Non-pharmacological Comfort Measures','collection','Collection 1','default_resource',true),
 ARRAY['pain assessment', 'self-report', 'pain scales', 'comfort', 'reassessment', 'non-pharmacological interventions', 'documentation']::text[],
 'nightingale-default-foundations-nursing-pain-assessment-comfort-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Skin Integrity and Basic Wound Care Principles',
 'foundations-nursing-skin-integrity-wound-care',
 'Skin assessment, wound description, principles of clean and aseptic technique, dressing safety, documentation and escalation of wound concerns.',
 $note13$
# Skin Integrity and Basic Wound Care Principles

## Learning outcomes
Describe the functions of skin, identify factors affecting wound healing, outline principles of wound assessment and explain safe preparation and documentation.

## Skin integrity and healing
Skin provides a protective barrier, supports temperature regulation and sensation, and contributes to fluid balance and immune defence. Skin integrity can be affected by pressure, friction, shear, moisture, trauma, circulation, nutrition, chronic illness, medicines and age. Wounds may be acute or chronic and can arise from surgery, injury, pressure or underlying disease. Healing progresses through overlapping biological phases; the appearance and speed of healing vary with the person and wound cause.

## Wound assessment
Assess the person as well as the wound. Consider pain, general condition, relevant history, allergies, circulation, nutrition, mobility and factors affecting healing. Describe the wound objectively using the approved assessment framework: location, type or likely cause, dimensions where trained and required, tissue appearance, wound edges, surrounding skin, exudate characteristics and odour after cleansing where relevant. Note devices or dressings and the person's response. Do not diagnose infection from one feature alone; consider the overall presentation and escalate concerns.

## Safe wound-care principles
Explain the procedure, obtain consent, provide privacy and prepare equipment before beginning. Perform hand hygiene and select PPE according to exposure risk. Use the prescribed or approved technique, maintaining clean or aseptic fields as required by wound type and facility protocol. Avoid touching key parts and sites unnecessarily. Use only approved solutions, products and dressings, following instructions and the care plan. Do not improvise substances or reuse single-use items. Dispose of waste safely and clean reusable equipment according to policy.

## Recognising concerns
Report increasing pain, spreading redness, warmth, swelling, unexpected discharge, wound breakdown, bleeding, systemic symptoms or delayed healing according to the urgency of the situation. Some wounds require specialist review. Do not independently start antimicrobial treatment or change a complex wound plan outside scope.

## Documentation and education
Record assessment findings, products and dressings used, the person's tolerance, education, escalation and planned review. Teach the person how to protect the area and when to seek help, within the approved plan. Respect privacy and cultural preferences.

## Review questions
1. Name five factors that can impair wound healing.
2. What should be included in an objective wound assessment?
3. Why is the prescribed wound-care plan important?
4. Which changes should be escalated for clinical review?

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Skills*, 2nd edition (2023), CC BY 4.0. Follow current facility wound-care protocols and product instructions.
$note13$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Skin Integrity and Basic Wound Care Principles','collection','Collection 1','default_resource',true),
 ARRAY['skin integrity', 'wound assessment', 'wound healing', 'aseptic technique', 'dressings', 'infection signs', 'documentation']::text[],
 'nightingale-default-foundations-nursing-skin-integrity-wound-care-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Medication Safety and the Nurse''s Role',
 'foundations-nursing-medication-safety',
 'Principles of safe medication practice, prescription review, patient identification, allergy checks, medicine rights, documentation and response to medication incidents.',
 $note14$
# Medication Safety and the Nurse's Role

## Learning outcomes
Describe the nurse's responsibilities in safe medication practice, identify common medication-use risks and explain what to do when an order or administration is unclear.

## Medication safety
Medication safety involves preventing avoidable harm throughout prescribing, dispensing, preparation, administration, monitoring and review. Errors may arise from confusing names or packaging, incomplete histories, interruptions, calculation mistakes, unclear orders, transcription, look-alike products, poor communication or inadequate monitoring. Safe systems reduce reliance on memory and encourage staff to pause when something does not make sense.

## Before administration
Work only within your training, legal authority and facility policy. Confirm that there is a valid, complete and authorised prescription or protocol. Verify the person's identity using approved identifiers. Check allergies and the nature of any previous reaction. Review the medicine, formulation, route, timing, relevant contraindications and monitoring requirements. Clarify illegible, incomplete, unusual or conflicting orders with the authorised prescriber or pharmacist before proceeding. Do not guess, copy an old order or administer a medicine because it is present at the bedside.

## Rights and checks
Programmes teach medicine-administration rights, commonly including the right person, medicine, dose, route, time, documentation, reason, assessment, education, evaluation and right to refuse. The exact checklist varies; use the institution's approved standard. Calculations must be independently checked when required, particularly for high-alert medicines, paediatric medicines and other locally designated risks. Never rely on memory for a dose or dilute, crush, split or alter a formulation without confirming that it is appropriate and authorised.

## During and after administration
Explain the medicine in language the person understands and respect the right to ask questions or refuse. Use appropriate infection prevention and safe preparation practices. Document only after administration, recording omissions or refusals according to policy. Monitor the intended response and possible adverse effects, and communicate concerns promptly. Medication reconciliation at transitions helps identify omissions, duplications and discrepancies.

## Errors and near misses
If an error or suspected adverse reaction occurs, prioritise immediate assessment and patient safety, seek urgent clinical assistance as indicated, notify the responsible clinician and follow the facility's incident reporting procedure. Be factual and transparent through authorised channels. Do not conceal, alter records or independently decide that no action is needed.

## Review questions
1. List six checks a nurse should complete before medicine administration.
2. What should be done when a prescription is unclear?
3. Why is allergy history more than a yes/no question?
4. Outline the response to a suspected medication error.

## Further reading and attribution
Original synthesis informed by WHO's *Medication Without Harm* initiative and Open RN, *Nursing Fundamentals* and *Nursing Skills*, CC BY 4.0. This note intentionally does not provide drug doses or treatment protocols; use current formularies, prescriptions and Kenyan institutional policy.
$note14$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Medication Safety and the Nurse''s Role','collection','Collection 1','default_resource',true),
 ARRAY['medication safety', 'prescription', 'allergy', 'medicine administration', 'high-alert medicines', 'adverse drug events', 'medication reconciliation']::text[],
 'nightingale-default-foundations-nursing-medication-safety-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Oxygenation and Basic Respiratory Assessment',
 'foundations-nursing-oxygenation-respiratory-observation',
 'Foundations of respiratory assessment, observation of breathing, oxygen saturation limitations, positioning, communication and escalation of respiratory distress.',
 $note15$
# Oxygenation and Basic Respiratory Assessment

## Learning outcomes
Describe the purpose of respiratory assessment, identify important observations, explain limitations of pulse oximetry and outline safe escalation of respiratory concerns.

## Oxygenation and nursing assessment
Oxygenation depends on ventilation, gas exchange, circulation and the body's ability to use oxygen. Respiratory problems may arise from airway obstruction, infection, lung disease, cardiac conditions, trauma, medicines or other causes. A nurse should assess the person, not rely on a monitor alone. New or worsening breathlessness, altered consciousness, cyanosis, inability to speak normally, marked work of breathing or other signs of acute distress require urgent response through the facility's emergency pathway.

## Respiratory history and observation
Ask about breathlessness, cough, sputum, chest discomfort, wheeze, fever, smoking or exposure history and relevant medical conditions, adapting questions to urgency. Observe respiratory rate, rhythm, depth, effort, chest movement, posture, ability to speak, use of accessory muscles, colour and level of alertness. Listen to the person's account and compare findings with their baseline. Respiratory rate should be observed without unnecessarily drawing attention to breathing, because people may consciously alter it.

## Pulse oximetry
A pulse oximeter estimates peripheral oxygen saturation and pulse rate. It does not measure ventilation or carbon dioxide and can be affected by movement, poor peripheral perfusion, cold extremities, sensor placement, nail products, device quality and other factors. Some devices may be less accurate in certain skin pigmentation ranges. Interpret the reading alongside symptoms, examination and trends. If a reading conflicts with the person's condition, check signal quality and repeat according to procedure while escalating clinical concern. Do not delay emergency care to troubleshoot a device.

## Positioning and oxygen therapy
Support a position that eases breathing when clinically appropriate and safe. Oxygen is a treatment requiring an authorised indication, appropriate device, target range and monitoring plan. Use oxygen only according to a prescription or approved emergency protocol and local policy. Do not independently select a flow rate or target based on a generic note. Check equipment safety, avoid ignition sources and monitor the person's response. Seek help if the person deteriorates or the prescribed plan is unclear.

## Documentation and review
Record respiratory observations, device and measurement context, symptoms, position, actions, escalation, oxygen therapy details as authorised and response. Reassess after interventions and communicate trends during handover.

## Review questions
1. List six features of respiratory assessment.
2. Name four factors that can affect pulse oximeter accuracy.
3. Why can a normal oxygen saturation reading not replace clinical assessment?
4. What should a nurse do when a person shows acute respiratory distress?

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Skills*, 2nd edition (2023), CC BY 4.0. Follow current facility oxygen therapy and emergency response protocols.
$note15$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Oxygenation and Basic Respiratory Assessment','collection','Collection 1','default_resource',true),
 ARRAY['oxygenation', 'respiratory assessment', 'breathing', 'oxygen saturation', 'respiratory distress', 'positioning', 'escalation']::text[],
 'nightingale-default-foundations-nursing-oxygenation-respiratory-observation-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 ),
(
 'Specimen Collection and Diagnostic Support',
 'foundations-nursing-specimen-collection-diagnostic-support',
 'General principles of correct patient identification, specimen preparation, collection, labelling, transport, infection prevention and communicating results.',
 $note16$
# Specimen Collection and Diagnostic Support

## Learning outcomes
Explain the nurse's role in safe specimen collection, identify common pre-analytical errors and describe how to handle and communicate results through approved systems.

## Purpose and responsibility
Specimens such as blood, urine, stool, sputum and swabs help clinicians investigate health concerns and monitor treatment. The nurse's role depends on training, authorisation and facility policy. Correct collection and handling are essential because errors before laboratory analysis can produce misleading results, repeat procedures, delays or harm.

## Before collection
Confirm that the test has been requested and clarify the purpose, timing, preparation requirements and any restrictions. Identify the person using the approved identifiers and match the request to the correct person. Explain the procedure, obtain consent as required and check relevant risks such as allergies, bleeding risk, isolation precautions or difficulty obtaining the sample. Prepare the correct container, equipment and PPE. Follow laboratory instructions for fasting, timing, special handling or transport; never assume all specimens follow the same process.

## Collection and labelling
Use the correct technique and container for the requested test. Maintain appropriate infection prevention and avoid contaminating the specimen. Collect sufficient material as specified by the laboratory, without adding unapproved substances. Label the container at the point of collection in the person's presence where feasible, using the required identifiers, date, time and collector details. Never pre-label empty containers or leave an unlabelled specimen for later identification. If a labelling error occurs, do not guess or relabel from memory; follow the laboratory rejection and recollection procedure.

## Transport and result follow-up
Secure the specimen, place it in the approved transport packaging and deliver it within the required time and conditions. Document collection, any difficulty, relevant observations and dispatch according to policy. Results must be reviewed by the authorised clinician or team. Communicate critical or unexpected results promptly through the approved escalation pathway and document who was informed, when and what action followed. Do not assume that sending a specimen means the result has been received or acted upon.

## Patient-centred considerations
Protect privacy and dignity, explain discomfort honestly, use age-appropriate support and avoid unnecessary repeat collection. If a person declines, document and inform the responsible clinician according to policy.

## Review questions
1. Why must a specimen be labelled at the point of collection?
2. List five pre-analytical errors that can affect test quality.
3. What should happen when a specimen label is incorrect?
4. Why is follow-up of critical results part of safe care?

## Further reading and attribution
Original synthesis informed by Open RN, *Nursing Skills*, 2nd edition (2023), CC BY 4.0. Follow the receiving laboratory's current specimen collection and transport manual.
$note16$,
 'nursing_notes',
 'Foundations of Nursing',
 'Diploma and degree nursing',
 jsonb_build_object('subject','Foundations of Nursing','unit','Fundamentals of Nursing','topic','Specimen Collection and Diagnostic Support','collection','Collection 1','default_resource',true),
 ARRAY['specimen collection', 'patient identification', 'laboratory testing', 'labelling', 'infection prevention', 'diagnostic support', 'critical results']::text[],
 'nightingale-default-foundations-nursing-specimen-collection-diagnostic-support-v1',
 'original',
 'Nightingale''s Hub editorial',
 'pending','pending','pending','draft',
 'Original educational resource awaiting the existing automated privacy, source, academic and clinical-safety checks.'
 )
on conflict (content_fingerprint) do nothing;

insert into public.knowledge_resource_provenance (
 resource_id, source_kind, source_reference, source_title, source_license,
 permission_status, verification_status
)
select resource.id,
 'open_educational_resource',
 'https://www.ncbi.nlm.nih.gov/books/NBK610815/ ; https://www.ncbi.nlm.nih.gov/books/NBK593210/',
 'Open RN, Nursing Fundamentals (2nd ed., 2024) and Nursing Skills (2nd ed., 2023)',
 'Creative Commons Attribution 4.0 International (CC BY 4.0); attribution and source links retained in each resource.',
 'permitted',
 'verified'
from public.knowledge_library_resources resource
where resource.content_fingerprint in (
 'nightingale-default-foundations-nursing-profession-scope-practice-v1',
  'nightingale-default-foundations-nursing-ethics-rights-consent-confidentiality-v1',
  'nightingale-default-foundations-nursing-communication-therapeutic-relationships-v1',
  'nightingale-default-foundations-nursing-process-clinical-reasoning-care-planning-v1',
  'nightingale-default-foundations-nursing-health-assessment-vital-signs-v1',
  'nightingale-default-foundations-nursing-patient-safety-risk-management-v1',
  'nightingale-default-foundations-nursing-documentation-record-keeping-handover-v1',
  'nightingale-default-foundations-nursing-personal-hygiene-comfort-sleep-v1',
  'nightingale-default-foundations-nursing-mobility-positioning-pressure-injury-v1',
  'nightingale-default-foundations-nursing-nutrition-hydration-feeding-v1',
  'nightingale-default-foundations-nursing-urinary-bowel-elimination-v1',
  'nightingale-default-foundations-nursing-pain-assessment-comfort-v1',
  'nightingale-default-foundations-nursing-skin-integrity-wound-care-v1',
  'nightingale-default-foundations-nursing-medication-safety-v1',
  'nightingale-default-foundations-nursing-oxygenation-respiratory-observation-v1',
  'nightingale-default-foundations-nursing-specimen-collection-diagnostic-support-v1'
)
and not exists (
 select 1 from public.knowledge_resource_provenance provenance
 where provenance.resource_id = resource.id
 and provenance.source_kind = 'open_educational_resource'
 and provenance.source_reference like 'https://www.ncbi.nlm.nih.gov/books/NBK610815/%'
);

insert into public.knowledge_resource_provenance (
 resource_id, source_kind, source_reference, source_title, source_license,
 permission_status, verification_status
)
select resource.id,
 'independently_authored',
 'Nightingale''s Hub original synthesis; Kenyan professional references cited within the resource.',
 'Nightingale''s Hub editorial',
 'Original independently authored educational text; no third-party textbook text reproduced. NCK publications are cited as references, not republished.',
 'permitted',
 'verified'
from public.knowledge_library_resources resource
where resource.content_fingerprint in (
 'nightingale-default-foundations-nursing-profession-scope-practice-v1',
  'nightingale-default-foundations-nursing-ethics-rights-consent-confidentiality-v1',
  'nightingale-default-foundations-nursing-communication-therapeutic-relationships-v1',
  'nightingale-default-foundations-nursing-process-clinical-reasoning-care-planning-v1',
  'nightingale-default-foundations-nursing-health-assessment-vital-signs-v1',
  'nightingale-default-foundations-nursing-patient-safety-risk-management-v1',
  'nightingale-default-foundations-nursing-documentation-record-keeping-handover-v1',
  'nightingale-default-foundations-nursing-personal-hygiene-comfort-sleep-v1',
  'nightingale-default-foundations-nursing-mobility-positioning-pressure-injury-v1',
  'nightingale-default-foundations-nursing-nutrition-hydration-feeding-v1',
  'nightingale-default-foundations-nursing-urinary-bowel-elimination-v1',
  'nightingale-default-foundations-nursing-pain-assessment-comfort-v1',
  'nightingale-default-foundations-nursing-skin-integrity-wound-care-v1',
  'nightingale-default-foundations-nursing-medication-safety-v1',
  'nightingale-default-foundations-nursing-oxygenation-respiratory-observation-v1',
  'nightingale-default-foundations-nursing-specimen-collection-diagnostic-support-v1'
)
and not exists (
 select 1 from public.knowledge_resource_provenance provenance
 where provenance.resource_id = resource.id
 and provenance.source_kind = 'independently_authored'
 and provenance.source_reference = 'Nightingale''s Hub original synthesis; Kenyan professional references cited within the resource.'
);

commit;
