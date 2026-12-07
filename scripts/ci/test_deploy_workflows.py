import re
import unittest
from pathlib import Path

import supabase_prod_guard as guard

REPO = Path(__file__).resolve().parents[2]
WORKFLOWS = REPO / ".github" / "workflows"
REUSABLE = (WORKFLOWS / "supabase-backend-deploy.yml").read_text(encoding="utf-8")
DEMO_CALLER = (WORKFLOWS / "deploy-backend.yml").read_text(encoding="utf-8")
PROD_CALLER = (WORKFLOWS / "deploy-production.yml").read_text(encoding="utf-8")
PRODUCTION_GATE = "inputs.target != 'production'"


def step_blocks(text):
    return re.split(r"\n(?=      - name:)", text)


def demo_tuple_versions(text):
    return {match.group(1) for match in re.finditer(r'\("(\d{4}[a-z]?)", "', text)}


class DeployCallerTests(unittest.TestCase):
    def test_demo_caller_keeps_push_trigger_and_targets_demo(self):
        self.assertIn("push:", DEMO_CALLER)
        self.assertIn("target: demo", DEMO_CALLER)
        self.assertIn("github_environment: ''", DEMO_CALLER)

    def test_production_caller_is_dispatch_only_and_requires_confirm(self):
        self.assertIn("workflow_dispatch:", PROD_CALLER)
        self.assertNotRegex(PROD_CALLER, r"(?m)^  (push|pull_request|schedule):")
        self.assertIn("confirm:", PROD_CALLER)
        self.assertIn("target: production", PROD_CALLER)
        self.assertIn("github_environment: production", PROD_CALLER)
        self.assertIn("expected_project_ref: ${{ inputs.confirm }}", PROD_CALLER)

    def test_reusable_job_binds_the_environment_from_input(self):
        self.assertIn("environment: ${{ inputs.github_environment }}", REUSABLE)


class StepGatingTests(unittest.TestCase):
    def test_demo_only_steps_never_run_for_production(self):
        for block in step_blocks(REUSABLE):
            code = "\n".join(line for line in block.splitlines() if not line.strip().startswith("#"))
            if "supabase db push" in code or "seed" in code.lower():
                self.assertIn(PRODUCTION_GATE, block, msg=block.splitlines()[0])


class MigrationCoverageTests(unittest.TestCase):
    def test_demo_explicit_list_matches_on_disk_migrations_from_0020(self):
        on_disk = {
            match.group(1)
            for name in (p.name for p in (REPO / "supabase" / "migrations").glob("*.sql"))
            for match in [guard.MIGRATION_FILE.match(name)]
            if match and match.group(1) >= "0020"
        }
        self.assertEqual(demo_tuple_versions(REUSABLE), on_disk)

    def test_production_chain_has_no_seed_files_and_unique_versions(self):
        names = [p.name for p in (REPO / "supabase" / "migrations").glob("*.sql")]
        chain = guard.migration_chain(names)
        self.assertEqual(len(chain), len(names))
        self.assertFalse(any("seed" in name.lower() for _, name in chain))


if __name__ == "__main__":
    unittest.main()
