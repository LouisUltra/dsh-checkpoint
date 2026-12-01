# Checkpoint Open Curriculum Examples

These 100% synthetic MIT-licensed curriculum files demonstrate public-data decoupling: schools, instructors, and learners can author any JSON curriculum following the same structure without editing plugin code.

- `mechanics-curriculum.json`: Introductory mechanics syllabus (3 chapters, 10 topics, prerequisite DAG, 3-unit review axis, and 8 synthetic diagnostic items).
- `calculus-curriculum.json`: Introductory single-variable calculus syllabus (3 chapters, 8 topics, prerequisite DAG, 3-unit review axis, and 6 synthetic diagnostic items).

Validate any custom curriculum JSON with `checkpoint_validate_curriculum` before loading it into a workspace store with `checkpoint_load_curriculum`.
