-- Seed the first built-in Nightingale's Hub central learning resource.
-- This is original educational content authored for the platform.
-- It enters as a draft so the existing verification and Global Admin
-- publication workflow remains authoritative. Re-running is idempotent.

begin;

insert into public.knowledge_library_resources (
  title,
  slug,
  summary,
  content_markdown,
  resource_type,
  subject,
  programme_level,
  catalogue_path,
  concepts,
  content_fingerprint,
  generation_provider,
  generation_model,
  privacy_check_status,
  source_check_status,
  quality_check_status,
  publication_status,
  publication_block_reason
)
values (
  'Infection Prevention and Control',
  'foundations-infection-prevention-and-control',
  'Foundational nursing notes covering the chain of infection, standard precautions, the WHO Five Moments for Hand Hygiene, PPE, transmission-based precautions, sharps safety, cleaning, sterilization, healthcare waste, documentation and original assessment questions.',
  $nightingale_content$
# Foundations of Nursing: Infection Prevention and Control

**Nightingale's Hub | Learning with Ease**  
**Collection 1 · Core nursing foundations**  
**Audience:** Diploma and degree nursing learners  
**Resource type:** Nursing notes

## Learning outcomes

By the end of this topic, the learner should be able to:
- Explain the purpose of infection prevention and control (IPC).
- Describe the six links in the chain of infection and identify ways to interrupt transmission.
- Apply standard precautions to routine nursing care.
- Explain the WHO Five Moments for Hand Hygiene.
- Select personal protective equipment (PPE) using a task-based risk assessment.
- Describe safe sharps, injection, cleaning, equipment-reprocessing, waste and linen practices.
- Explain when transmission-based precautions and urgent exposure reporting are needed.

## 1. Introduction to infection prevention and control

Infection prevention and control (IPC) comprises evidence-informed practices, systems and behaviours that prevent or reduce the transmission of infectious agents in healthcare settings. IPC protects patients, healthcare workers, visitors and the wider community. Healthcare-associated infections (HAIs) are infections acquired during or as a result of healthcare that were not present or incubating when care began. Risks may be associated with invasive devices, procedures, contaminated equipment, the environment or person-to-person transmission.

IPC is everyone's responsibility. Safe care requires consistent practice, adequate supplies, training, leadership, surveillance, teamwork and a culture in which staff report hazards and seek help when unsure.

## 2. The chain of infection

The chain of infection is a model of six links that must connect for an infectious agent to spread:

1. **Infectious agent:** a microorganism capable of causing infection, such as a bacterium, virus, fungus or parasite.
2. **Reservoir:** where the agent lives or multiplies, such as a person, animal, water, soil or contaminated equipment.
3. **Portal of exit:** the route by which it leaves the reservoir, such as respiratory secretions, blood, wound drainage, faeces or urine.
4. **Mode of transmission:** how it moves, including direct or indirect contact, droplets, airborne particles, contaminated food or water, or vectors.
5. **Portal of entry:** the route into another host, such as the respiratory tract, mucous membranes, broken skin or an invasive device.
6. **Susceptible host:** a person who may develop infection because of factors such as age, illness, immune status, wounds or invasive devices.

Nursing actions interrupt the chain. Hand hygiene interrupts transfer by hands; PPE reduces exposure; cleaning and disinfection reduce environmental contamination; safe injection and sharps practices prevent blood exposure; respiratory hygiene and appropriate additional precautions reduce respiratory spread. Vaccination can reduce susceptibility to vaccine-preventable infections.

## 3. Standard precautions

Standard precautions are the minimum IPC practices used for every patient, in every care setting, whether or not infection is suspected or confirmed. They are based on the principle that blood, body fluids, secretions and excretions (except sweat), non-intact skin and mucous membranes may present an infection risk.

Core components include:
- Hand hygiene at the appropriate moments.
- Risk-based selection and correct use of PPE.
- Respiratory hygiene and cough etiquette.
- Safe injection and medication practices.
- Sharps injury prevention and safe disposal.
- Cleaning and disinfection of the environment and shared equipment.
- Safe handling, transport and reprocessing of reusable medical equipment.
- Safe handling of linen and healthcare waste.

**Gloves do not replace hand hygiene.** Perform hand hygiene when indicated before putting on gloves and after removing them. Change gloves between patients and between tasks when contamination may be transferred. Gloves are selected according to anticipated exposure, not simply because a patient is present.

## 4. Hand hygiene: the WHO Five Moments

Hand hygiene is one of the most important ways to prevent healthcare-associated transmission. It includes handwashing with soap and water and use of an appropriate alcohol-based hand rub (ABHR), following product instructions and local policy.

The WHO Five Moments are:

1. **Before touching a patient** — protects the patient from microorganisms carried on the healthcare worker's hands.
2. **Before a clean/aseptic procedure** — prevents microorganisms entering a vulnerable body site or device-related pathway.
3. **After body-fluid exposure risk** — protects the worker and environment after potential exposure, including after glove removal.
4. **After touching a patient** — reduces transfer from the patient to the worker and environment.
5. **After touching patient surroundings** — applies after contact with the patient's immediate environment even if the patient was not touched.

Use ABHR for routine clinical hand hygiene when hands are not visibly dirty and the product is appropriate. Use soap and water when hands are visibly soiled and in situations specified by current guidance or facility policy. Certain pathogen-specific situations require soap and water; follow current IPC instructions.

For ABHR, apply enough product to cover all hand surfaces and rub until dry. WHO technique guidance commonly specifies 20–30 seconds. For soap-and-water handwashing, wet hands, apply soap, rub palms, backs of hands, between fingers, thumbs, fingertips and around nails, rinse and dry thoroughly. WHO technique guidance commonly specifies 40–60 seconds. Follow the product instructions and facility procedure. Keep hands and nails suitable for clinical practice and follow institutional rules on jewellery and artificial nails.

## 5. Personal protective equipment

PPE is equipment worn to reduce exposure to infectious material. Select it using a task-specific risk assessment, the likely route of exposure and anticipated contact with blood, body fluids, secretions, excretions or respiratory particles.

- **Gloves:** when contact with blood, body fluids, mucous membranes, non-intact skin or contaminated equipment is anticipated.
- **Gown or apron:** when clothing or skin may be exposed to splashes, sprays or contamination.
- **Medical mask:** when indicated by the task, source-control needs or transmission precautions.
- **Eye protection or face shield:** when splashes or sprays may reach the eyes, nose or mouth.
- **Respirator:** when required for airborne hazards or a specific transmission precaution; fit, selection and use require training and facility policy.

Put on and remove PPE in the sequence taught by the facility for the equipment in use. Avoid touching the face or clean surfaces with contaminated gloves. Dispose of single-use PPE safely and perform hand hygiene after removal. Report damaged or unavailable PPE.

## 6. Respiratory hygiene and additional precautions

Respiratory hygiene includes covering coughs and sneezes, using tissues where available, disposing of them safely, performing hand hygiene and supporting source control for people with respiratory symptoms. Facilities should provide instructions and supplies.

Transmission-based precautions are additional measures used when standard precautions alone may not be sufficient:
- **Contact precautions:** for spread through direct contact with a patient or indirect contact with contaminated surfaces or equipment.
- **Droplet precautions:** for infections spread through respiratory droplets at close range, according to pathogen-specific guidance.
- **Airborne precautions:** for pathogens that can remain infectious in the air and require appropriate ventilation and respiratory protection.

Room placement, PPE, transport measures and duration depend on the organism, clinical situation and current national and facility guidance. Do not guess the required isolation measures; seek advice from the IPC team or supervisor. Additional precautions supplement, not replace, standard precautions.

## 7. Sharps safety and safe injections

- Avoid recapping used needles. If an exceptional procedure makes recapping unavoidable, use an approved one-handed technique or mechanical device in accordance with policy.
- Dispose of needles and other sharps immediately after use in an approved puncture-resistant sharps container close to the point of use.
- Do not overfill sharps containers; close and replace them at the designated fill line or as required by policy.
- Never leave exposed sharps on beds, trays or work surfaces or pass them carelessly between staff.
- Use a new sterile needle and syringe for each injection and each patient. Never reuse a syringe, even if the needle is changed.
- Use aseptic technique and follow medication preparation, vial and injection safety procedures.

If a needlestick, sharps injury or splash exposure occurs, follow the facility's exposure protocol immediately: perform appropriate first aid, report promptly, obtain urgent assessment and follow indicated testing, prophylaxis and follow-up. Do not wait for symptoms. This learning resource is not a post-exposure treatment protocol; time-sensitive decisions must be made by the designated clinical service under current guidance.

## 8. Cleaning, disinfection and sterilization

These terms are not interchangeable:

- **Cleaning** physically removes dirt and organic material. It is an essential first step before effective disinfection or sterilization.
- **Disinfection** reduces or inactivates many pathogenic microorganisms on inanimate objects. Effectiveness depends on the product, concentration, contact time, surface and organism.
- **Sterilization** is a validated process intended to destroy or remove all forms of microbial life, including bacterial spores.

Follow approved cleaning schedules, product labels, dilution instructions and required contact times. Use appropriate PPE and never mix chemicals or improvise disinfectant concentrations. Clean shared patient-care equipment between patients and whenever visibly soiled. Reprocess reusable equipment according to its intended use and risk classification. Critical instruments that enter sterile tissue or the vascular system require sterilization. Keep clean and contaminated equipment separate and store processed items appropriately.

## 9. Healthcare waste and linen

Segregate waste at the point where it is generated, using the containers and colour-coding system required by current Kenyan regulations and the facility. Do not rely on a colour code remembered from another country or institution. Do not sort waste by hand after disposal.

Place sharps directly into approved sharps containers. Use designated containers for infectious or potentially contaminated waste. Do not overfill containers; secure and move them through approved routes. Handle used linen as little as possible and do not shake it. Bag it at the point of use and follow facility laundry and transport procedures. Perform hand hygiene after handling waste or used linen and after removing gloves.

## 10. Nursing responsibilities and documentation

Nurses support IPC through consistent practice, patient and family education, role modelling, early recognition and reporting, accurate documentation and participation in audits and improvement activities.

- Assess infection risks and apply standard precautions consistently.
- Use PPE and hand hygiene correctly and encourage safe practice respectfully.
- Recognise and promptly report suspected healthcare-associated infection, outbreaks, exposure incidents, equipment failures and shortages of essential IPC supplies.
- Document relevant observations, precautions, patient education, incidents and actions accurately and objectively in the appropriate record.
- Maintain confidentiality and avoid stigmatising patients who require additional precautions.
- Follow current facility policies and seek supervision when unsure.

## 11. Revision summary

- IPC protects patients, staff, visitors and communities by interrupting transmission.
- The chain of infection has six links: agent, reservoir, portal of exit, mode of transmission, portal of entry and susceptible host.
- Standard precautions apply to every patient, every time, in every care setting.
- The Five Moments are before patient contact; before an aseptic procedure; after body-fluid exposure risk; after patient contact; and after touching patient surroundings.
- Use ABHR when appropriate and hands are not visibly dirty; use soap and water for visible soil and when guidance requires it.
- PPE selection is risk-based; gloves never replace hand hygiene.
- Safe injection, sharps disposal, environmental cleaning, equipment reprocessing, waste segregation and linen handling are essential.
- Transmission-based precautions add measures for specific suspected or confirmed infections.
- Report exposure incidents and IPC hazards promptly and follow facility protocols.

## 12. Self-assessment questions

### Multiple-choice questions

**1. What best describes standard precautions?**  
A. They are used only for confirmed infections.  
B. They are minimum practices applied to all patients in all care settings.  
C. They are required only in operating theatres.  
D. They replace transmission-based precautions.  
**Answer: B.** Standard precautions apply regardless of known infection status.

**2. Which hand-hygiene moment applies immediately before inserting a peripheral IV cannula?**  
A. After touching patient surroundings.  
B. Before touching a patient.  
C. Before a clean/aseptic procedure.  
D. After body-fluid exposure risk.  
**Answer: C.** Hand hygiene before an aseptic procedure protects a vulnerable site.

**3. What should a nurse do after removing gloves used for wound care?**  
A. Put on new gloves without cleaning hands.  
B. Perform hand hygiene.  
C. Touch the notes first.  
D. Rinse the gloves for reuse.  
**Answer: B.** Hand hygiene is required after glove removal.

**4. When is soap and water particularly indicated?**  
A. Whenever hands are visibly soiled.  
B. Only before entering the ward.  
C. Only after touching intact skin.  
D. Never when ABHR is available.  
**Answer: A.** Soap and water remove visible soil; follow pathogen-specific guidance too.

**5. Which action interrupts transmission by hands?**  
A. Hand hygiene between patient contacts.  
B. Ignoring a contaminated surface.  
C. Reusing a syringe after changing the needle.  
D. Leaving used linen on the floor.  
**Answer: A.** Hand hygiene interrupts transfer by hands.

**6. Which PPE protects the eyes from anticipated splashes?**  
A. Gloves only.  
B. Eye protection or face shield.  
C. Shoe covers only.  
D. Apron only.  
**Answer: B.** Eye protection protects mucous membranes from splashes.

**7. What is the safest action after using a needle?**  
A. Recap it with both hands.  
B. Leave it on the trolley.  
C. Dispose of it immediately in an approved sharps container.  
D. Break it before disposal.  
**Answer: C.** Immediate disposal reduces needlestick risk.

**8. A nurse touches a patient's bed rail but not the patient. Which moment applies?**  
A. Before touching a patient.  
B. Before an aseptic procedure.  
C. After touching patient surroundings.  
D. Only after visible contamination.  
**Answer: C.** The fifth moment applies after contact with the patient's immediate surroundings.

**9. Why is cleaning needed before disinfection?**  
A. It makes an item sterile automatically.  
B. It removes soil and organic material that can interfere with subsequent processing.  
C. It replaces PPE.  
D. It makes all microorganisms harmless.  
**Answer: B.** Cleaning supports effective disinfection or sterilization.

**10. Which statement about gloves is correct?**  
A. Gloves replace hand hygiene.  
B. The same gloves can be used for multiple patients if they look clean.  
C. Gloves are selected according to anticipated exposure and task.  
D. Gloves are required for every contact with intact skin.  
**Answer: C.** Glove use is risk-based and hand hygiene remains necessary.

**11. Which action supports respiratory hygiene?**  
A. Encourage covering coughs, safe tissue disposal and hand hygiene.  
B. Encourage coughing into hands and touching surfaces.  
C. Ignore symptoms if the patient is afebrile.  
D. Share tissues between patients.  
**Answer: A.** Respiratory hygiene reduces contamination and spread.

**12. What is sterilization?**  
A. Removal of visible dirt only.  
B. Reduction of some microorganisms on surfaces.  
C. A validated process intended to destroy or remove all forms of microbial life, including spores.  
D. Wiping an item with water.  
**Answer: C.** Sterilization is distinct from cleaning and disinfection.

**13. What is the best response to a needlestick injury?**  
A. Wait for symptoms.  
B. Hide the incident.  
C. Follow first aid and promptly report for urgent assessment under facility protocol.  
D. Apply disinfectant and continue without reporting.  
**Answer: C.** Prompt reporting and urgent assessment are essential.

**14. What are transmission-based precautions?**  
A. A replacement for standard precautions.  
B. Additional measures for particular suspected or confirmed infections.  
C. Measures only for visitors.  
D. A substitute for environmental cleaning.  
**Answer: B.** They supplement standard precautions.

**15. Which waste practice is safest?**  
A. Mix all waste and sort it later by hand.  
B. Segregate waste where it is generated using the facility's approved system.  
C. Place sharps in ordinary refuse bags.  
D. Overfill containers.  
**Answer: B.** Point-of-generation segregation reduces exposure and handling risks.

### Structured questions and marking guides

**Question 1 — Chain of infection (5 marks)**  
List the six links in the chain of infection and give one nursing action that can interrupt any one link.  
**Marking guide:** Infectious agent (1); reservoir (1); portal of exit (1); mode of transmission (1); portal of entry (1); susceptible host may be accepted as an additional correct link. Award up to five for distinct links. Accept an appropriate action such as hand hygiene, PPE, cleaning, safe sharps practice or appropriate additional precautions.

**Question 2 — Hand hygiene (5 marks)**  
State the WHO Five Moments for Hand Hygiene.  
**Marking guide:** Before touching a patient (1); before a clean/aseptic procedure (1); after body-fluid exposure risk (1); after touching a patient (1); after touching patient surroundings (1).

**Question 3 — Standard precautions (5 marks)**  
Describe five components of standard precautions.  
**Marking guide:** Hand hygiene (1); risk-based PPE (1); respiratory hygiene (1); safe injection and sharps practices (1); environmental cleaning, equipment reprocessing, waste or linen safety (1). Award one mark for each distinct component.

**Question 4 — Clinical scenario (10 marks)**  
A nurse is assigned to a patient with a draining wound. Describe IPC actions before, during and after wound care.  
**Marking guide:** Hand hygiene before patient contact and before the aseptic procedure (2); assess exposure risk and select appropriate PPE (2); use aseptic technique and protect clean supplies (2); dispose of waste and sharps safely and arrange equipment reprocessing (2); remove PPE safely, perform hand hygiene, clean the area as required and document/report relevant findings (2). Accept clinically equivalent answers.

**Question 5 — Needlestick injury (10 marks)**  
A used needle punctures a nurse's finger. Explain immediate actions and follow-up.  
**Marking guide:** Stop activity safely and perform appropriate first aid under facility protocol (2); promptly report to the supervisor/designated occupational health or emergency service (2); obtain urgent confidential risk assessment (2); follow authorised guidance on baseline/follow-up testing and any indicated post-exposure prophylaxis without delay (2); complete incident documentation, attend follow-up and consider prevention of recurrence (2). Do not require learners to prescribe medicines or state drug regimens.

## 13. Practical learning activities

- Demonstrate handwashing and ABHR technique using the institution's approved checklist; have a peer observe all hand surfaces and timing.
- Use a ward-based scenario to identify the six links in the chain of infection and propose points where transmission can be interrupted.
- Practise selecting PPE for different care tasks using a risk-assessment approach under instructor supervision.
- Conduct a supervised walk-through to identify hand-hygiene facilities, sharps containers, waste segregation points and cleaning schedules.
- Discuss the response to a needlestick injury using the clinical placement facility's current exposure protocol.

## References and further reading

This is original educational content synthesised from public guidance; it is not a reproduction of a textbook and is not an official Kenyan curriculum document.

- World Health Organization (2022). *Standard precautions for the prevention and control of infections: aide-memoire.* https://www.who.int/publications/i/item/WHO-UHL-IHS-IPC-2022.1
- World Health Organization. *Five moments for hand hygiene.* https://www.who.int/publications/m/item/five-moments-for-hand-hygiene/
- World Health Organization. *Key resources on hand hygiene.* https://www.who.int/campaigns/world-hand-hygiene-day/key-resources-on-hand-hygiene
- Centers for Disease Control and Prevention (2024). *Standard Precautions for All Patient Care.* https://www.cdc.gov/infection-control/hcp/basics/standard-precautions.html
- Centers for Disease Control and Prevention. *Core Infection Prevention and Control Practices for Safe Healthcare Delivery in All Settings.* https://www.cdc.gov/infection-control/hcp/core-practices/
- World Health Organization (2016). *Guidelines on core components of infection prevention and control programmes at the national and acute health care facility level.* https://www.who.int/publications/i/item/9789241549929
- Kenya Ministry of Health (2010). *National Infection Prevention and Control Guidelines for Health Care Services in Kenya.* Verify whether newer Ministry of Health or facility guidance supersedes this edition. https://extranet.who.int/cpcd/sites/default/files/public_file_repository/KEN_Kenya_National-Infection-Prevention-and-Control-Guidelines-for-Health-Care-Services-in-Kenya_2010.pdf

## Clinical-use notice

This resource supports education and supervised learning. Clinical decisions, isolation requirements, PPE selection, waste colour coding, disinfectant use, sterilization processes and post-exposure management must follow the latest applicable Kenyan Ministry of Health guidance, professional requirements and the learner's placement-facility policies. Where guidance differs or is unclear, escalate to the clinical instructor or designated IPC team. Educators should review this resource against the current course syllabus before formal assessment.

$nightingale_content$,
  'nursing_notes',
  'Foundations of Nursing',
  'Diploma and degree nursing',
  jsonb_build_object(
    'subject', 'Foundations of Nursing',
    'unit', 'Fundamentals of Nursing',
    'topic', 'Infection Prevention and Control',
    'collection', 'Collection 1',
    'default_resource', true
  ),
  array[
    'infection prevention and control',
    'chain of infection',
    'standard precautions',
    'hand hygiene',
    'WHO Five Moments',
    'personal protective equipment',
    'transmission-based precautions',
    'sharps safety',
    'safe injection',
    'cleaning',
    'disinfection',
    'sterilization',
    'healthcare waste',
    'nursing documentation'
  ],
  'nightingale-default-foundations-ipc-collection-1-v1',
  'original',
  'Nightingale''s Hub editorial',
  'pending',
  'pending',
  'pending',
  'draft',
  'Built-in original learning resource. Awaiting automated privacy, source and academic/clinical quality verification before publication.'
)
on conflict (content_fingerprint) do nothing;

insert into public.knowledge_resource_provenance (
  resource_id,
  source_kind,
  source_reference,
  source_title,
  source_license,
  permission_status,
  verification_status
)
select
  resource.id,
  'independently_authored',
  'Nightingale''s Hub original educational content; source references are listed within the learning resource.',
  'Nightingale''s Hub editorial team',
  'Original educational content authored for Nightingale''s Hub; external guidance is attributed in the resource references.',
  'permitted',
  'verified'
from public.knowledge_library_resources resource
where resource.content_fingerprint = 'nightingale-default-foundations-ipc-collection-1-v1'
  and not exists (
    select 1
    from public.knowledge_resource_provenance provenance
    where provenance.resource_id = resource.id
      and provenance.source_kind = 'independently_authored'
      and provenance.source_reference = 'Nightingale''s Hub original educational content; source references are listed within the learning resource.'
  );

commit;
