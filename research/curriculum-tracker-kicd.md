# Smart Curriculum Tracker — KICD research notes

Updated: 2026-12-03

## Authoritative sources

1. **KICD Regular Curriculum Designs catalogue**: https://kicd.ac.ke/cbc-materials/curriculum-designs/regular-curriculum-designs/
   - KICD presents the official designs by education level. Junior School is Grades 7–9, with designs organised by grade and learning area.
   - The catalogue links to the dedicated Junior School Designs page, which is the preferred source for current Grade 7–9 design documents.

2. **KICD Basic Education Curriculum Framework (2017)**: https://kicd.ac.ke/wp-content/uploads/2017/10/CURRICULUMFRAMEWORK.pdf
   - The framework defines subjects/learning areas and describes the organisation of basic education, including Middle School and Lower Secondary.
   - It treats curriculum designs as implementation guidance and emphasises formative assessment and curriculum implementation monitoring. It does not provide a school-specific academic calendar or a universal week-by-week coverage plan.

3. **KICD Curriculum Designs Volume Two**: https://kicd.ac.ke/wp-content/uploads/2017/10/volume-2-curriculum-designs-September-2017.pdf
   - KICD design tables use the hierarchy `Strand` → `Sub-Strand` and include the specific learning outcomes, suggested learning experiences and key inquiry questions.
   - Sub-strands may carry an explicit lesson allocation in parentheses. Examples in the extracted Mathematics Activities section include `1.1 Number Concept (20 lessons)`, `2.4 Time (10 lessons)`, and `2.5 Money (10 lessons)`.
   - This means the tracker should preserve a lesson-allocation field where available and should not infer a universal number of weeks from the sub-strand name alone.

## Product interpretation

- KICD supplies the curriculum hierarchy and, in many designs, lesson allocations. It does not supply a single universal school-term week mapping that can be safely applied to every school timetable.
- The application therefore stores official/default lesson allocation and optional default target week data separately from school-specific mappings. School admins can override or assign `term`, `target_week`, and lessons per week for their own calendar.
- A term/week is calculated from the school's active academic term start date and the current date. A topic is overdue only when its target week has passed within the same active term and its teacher/class coverage record has no `date_taught`.
- The KICD-backed seed data currently in the repository contains curriculum hierarchy rows used by the app. Tracker mapping must link to the existing curriculum hierarchy IDs rather than duplicating names.

## Implementation constraints from sources

- Treat lesson allocations as a planning input, not proof that a topic was taught.
- Keep source URLs on curriculum mapping records where a mapping is based on official KICD material.
- Make school-specific week assignments editable because term calendars, lesson frequency, examinations and holidays vary by school.
