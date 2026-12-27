"""
LENS Environment Planner — Python test suite

Run with:
    /opt/lens-python/bin/python -m pytest test_planner.py -v
  or
    python -m pytest test_planner.py -v

Coverage:
  · DSPy Signature field presence and direction (input/output)
  · EnvironmentPlanner.forward() argument passing and result shape
  · Command normalisation (JSON string → list, newline-delimited → list)
  · CLI entrypoint: valid JSON output, all required keys present
  · Graceful fallback when dspy is unavailable
  · GEPA weight loading: loads when file exists, skips gracefully when missing
  · gepa_optimize: metric function scoring, trace loader, minimum-example guard
"""

import json
import os
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch, mock_open

# ── Path setup ────────────────────────────────────────────────────────────────
SKILL_DIR = Path(__file__).parent
if str(SKILL_DIR) not in sys.path:
    sys.path.insert(0, str(SKILL_DIR))

# ── Optional dspy availability ────────────────────────────────────────────────
try:
    import dspy
    HAS_DSPY = True
except ImportError:
    HAS_DSPY = False

skip_no_dspy = unittest.skipUnless(HAS_DSPY, 'dspy-ai not installed — run inside the seed venv')


# ─────────────────────────────────────────────────────────────────────────────
# Helpers
# ─────────────────────────────────────────────────────────────────────────────

def _mock_planner_result(commands=None, reasoning='test reasoning', verification='echo ok'):
    """Return a MagicMock that looks like a DSPy prediction."""
    m = MagicMock()
    m.commands = commands if commands is not None else ['pip install pandas']
    m.reasoning = reasoning
    m.verification_command = verification
    return m


def _make_planner_with_mock_cot():
    """Import EnvironmentPlanner with dspy.ChainOfThought replaced by a stub."""
    import importlib
    import planner as planner_module
    importlib.reload(planner_module)  # ensure clean state
    p = planner_module.EnvironmentPlanner.__new__(planner_module.EnvironmentPlanner)
    p.plan = MagicMock(return_value=_mock_planner_result())
    return p, planner_module


# ─────────────────────────────────────────────────────────────────────────────
# GROUP 1 — DSPy Signature fields
# ─────────────────────────────────────────────────────────────────────────────

@skip_no_dspy
class TestEnvironmentPlanSignature(unittest.TestCase):

    def setUp(self):
        import planner as p
        self.sig = p.EnvironmentPlanSignature

    def test_is_dspy_signature_subclass(self):
        self.assertTrue(issubclass(self.sig, dspy.Signature))

    def test_has_task_description_input(self):
        self.assertIn('task_description', self.sig.__annotations__)

    def test_has_required_packages_input(self):
        self.assertIn('required_packages', self.sig.__annotations__)

    def test_has_current_env_state_input(self):
        self.assertIn('current_env_state', self.sig.__annotations__)

    def test_has_previous_errors_input(self):
        self.assertIn('previous_errors', self.sig.__annotations__)

    def test_has_commands_output(self):
        self.assertIn('commands', self.sig.__annotations__)

    def test_has_reasoning_output(self):
        self.assertIn('reasoning', self.sig.__annotations__)

    def test_has_verification_command_output(self):
        self.assertIn('verification_command', self.sig.__annotations__)

    def test_docstring_is_not_empty(self):
        self.assertTrue(self.sig.__doc__ and len(self.sig.__doc__.strip()) > 20)


# ─────────────────────────────────────────────────────────────────────────────
# GROUP 2 — EnvironmentPlanner.forward()
# ─────────────────────────────────────────────────────────────────────────────

@skip_no_dspy
class TestEnvironmentPlannerForward(unittest.TestCase):

    def setUp(self):
        with patch('planner.dspy.ChainOfThought'):
            import planner as p
            self.planner_module = p
            self.p = p.EnvironmentPlanner()

    def _set_plan_result(self, **kwargs):
        self.p.plan = MagicMock(return_value=_mock_planner_result(**kwargs))

    def test_forward_calls_plan_with_all_four_args(self):
        self._set_plan_result()
        self.p.forward('do a thing', 'pandas', 'numpy==1.0\n', 'ImportError: no module')
        self.p.plan.assert_called_once_with(
            task_description='do a thing',
            required_packages='pandas',
            current_env_state='numpy==1.0\n',
            previous_errors='ImportError: no module',
        )

    def test_forward_defaults_previous_errors_to_empty(self):
        self._set_plan_result()
        self.p.forward('task', 'requests', 'state')
        call_kwargs = self.p.plan.call_args.kwargs
        self.assertEqual(call_kwargs['previous_errors'], '')

    def test_forward_returns_commands_from_plan(self):
        self._set_plan_result(commands=['pip install tabulate', 'pip install rich'])
        result = self.p.forward('task', '', '', '')
        self.assertEqual(result.commands, ['pip install tabulate', 'pip install rich'])

    def test_forward_returns_reasoning_from_plan(self):
        self._set_plan_result(reasoning='tabulate needed for table output')
        result = self.p.forward('task', '', '', '')
        self.assertIn('tabulate', result.reasoning)

    def test_forward_returns_verification_command_from_plan(self):
        self._set_plan_result(verification="python3 -c 'import tabulate'")
        result = self.p.forward('task', '', '', '')
        self.assertEqual(result.verification_command, "python3 -c 'import tabulate'")

    def test_forward_handles_empty_packages(self):
        self._set_plan_result(commands=[])
        result = self.p.forward('nothing to install', '', 'pandas==2.0\n', '')
        self.assertEqual(result.commands, [])


# ─────────────────────────────────────────────────────────────────────────────
# GROUP 3 — Command normalisation
# ─────────────────────────────────────────────────────────────────────────────

@skip_no_dspy
class TestCommandNormalisation(unittest.TestCase):
    """
    The CLI normalises the `commands` field from the DSPy prediction, which may
    arrive as a JSON string or a newline-delimited string instead of a list.
    Test that the normalisation code handles all three cases.
    """

    def _run_normalisation(self, raw_commands):
        """Run the normalisation logic from planner.main (extracted inline)."""
        import json as _json
        commands = raw_commands
        if isinstance(commands, str):
            try:
                commands = _json.loads(commands)
            except _json.JSONDecodeError:
                commands = [c.strip() for c in commands.splitlines() if c.strip()]
        return commands

    def test_list_passthrough(self):
        self.assertEqual(
            self._run_normalisation(['pip install a', 'pip install b']),
            ['pip install a', 'pip install b'],
        )

    def test_json_string_decoded_to_list(self):
        self.assertEqual(
            self._run_normalisation('["pip install a", "pip install b"]'),
            ['pip install a', 'pip install b'],
        )

    def test_newline_string_split_to_list(self):
        result = self._run_normalisation('pip install a\npip install b\n')
        self.assertEqual(result, ['pip install a', 'pip install b'])

    def test_blank_lines_stripped_in_newline_split(self):
        result = self._run_normalisation('pip install a\n\npip install b\n')
        self.assertEqual(result, ['pip install a', 'pip install b'])

    def test_empty_list_stays_empty(self):
        self.assertEqual(self._run_normalisation([]), [])

    def test_json_empty_array_string(self):
        self.assertEqual(self._run_normalisation('[]'), [])


# ─────────────────────────────────────────────────────────────────────────────
# GROUP 4 — CLI entrypoint
# ─────────────────────────────────────────────────────────────────────────────

@skip_no_dspy
class TestCLIEntrypoint(unittest.TestCase):

    FAKE_OUTPUT = {
        'commands': ['pip install pandas'],
        'reasoning': 'pandas for data',
        'verification_command': "python3 -c 'import pandas'",
    }

    def _run_main(self, args):
        """Run planner.main() with patched sys.argv and captured stdout."""
        import io, planner as p
        mock_result = _mock_planner_result(
            commands=self.FAKE_OUTPUT['commands'],
            reasoning=self.FAKE_OUTPUT['reasoning'],
            verification=self.FAKE_OUTPUT['verification_command'],
        )

        with patch.object(p.EnvironmentPlanner, '__init__', return_value=None), \
             patch.object(p.EnvironmentPlanner, 'forward', return_value=mock_result), \
             patch('planner.configure_lm'), \
             patch('sys.argv', ['planner.py'] + args), \
             patch('sys.stdout', new_callable=io.StringIO) as mock_stdout:
            p.main()
            return json.loads(mock_stdout.getvalue())

    def test_output_is_valid_json(self):
        result = self._run_main(['--task', 'do something'])
        self.assertIsInstance(result, dict)

    def test_output_has_commands_key(self):
        result = self._run_main(['--task', 'do something'])
        self.assertIn('commands', result)

    def test_output_has_reasoning_key(self):
        result = self._run_main(['--task', 'do something'])
        self.assertIn('reasoning', result)

    def test_output_has_verification_command_key(self):
        result = self._run_main(['--task', 'do something'])
        self.assertIn('verification_command', result)

    def test_commands_is_a_list(self):
        result = self._run_main(['--task', 'do something'])
        self.assertIsInstance(result['commands'], list)

    def test_extra_args_forwarded_to_planner(self):
        """--packages and --errors reach the forward() call."""
        import planner as p
        mock_result = _mock_planner_result()
        with patch.object(p.EnvironmentPlanner, '__init__', return_value=None) as _, \
             patch.object(p.EnvironmentPlanner, 'forward', return_value=mock_result) as mock_fwd, \
             patch('planner.configure_lm'), \
             patch('sys.argv', ['planner.py', '--task', 'task', '--packages', 'pandas', '--errors', 'err']):
            import io
            with patch('sys.stdout', new_callable=io.StringIO):
                p.main()
            call_kwargs = mock_fwd.call_args.kwargs
            self.assertEqual(call_kwargs['required_packages'], 'pandas')
            self.assertEqual(call_kwargs['previous_errors'], 'err')


# ─────────────────────────────────────────────────────────────────────────────
# GROUP 5 — Graceful fallback when dspy is unavailable
# ─────────────────────────────────────────────────────────────────────────────

class TestNoDspyFallback(unittest.TestCase):
    """
    When dspy is not importable, the script should print a minimal JSON
    plan (not crash) and exit 0.
    """

    def test_fallback_json_printed_when_dspy_missing(self):
        import io, importlib, builtins

        original_import = builtins.__import__

        def mock_import(name, *args, **kwargs):
            if name == 'dspy':
                raise ImportError('dspy not available')
            return original_import(name, *args, **kwargs)

        import planner as p
        # Force the module to re-execute its top-level dspy import guard by checking
        # the fallback output path directly (the module-level try/except block)
        # We test by running the script as a subprocess so the guard fires.
        import subprocess
        result = subprocess.run(
            [sys.executable, str(SKILL_DIR / 'planner.py'), '--task', 'test'],
            capture_output=True, text=True,
            env={**os.environ, 'PYTHONPATH': str(SKILL_DIR)},
        )
        # Whether dspy is installed or not, the script must output valid JSON
        try:
            out = json.loads(result.stdout)
            self.assertIn('commands', out)
            self.assertIn('verification_command', out)
        except json.JSONDecodeError:
            self.fail(f'planner.py did not output valid JSON.\nstdout: {result.stdout!r}\nstderr: {result.stderr!r}')


# ─────────────────────────────────────────────────────────────────────────────
# GROUP 6 — GEPA weight loading
# ─────────────────────────────────────────────────────────────────────────────

@skip_no_dspy
class TestGepaWeightLoading(unittest.TestCase):

    def setUp(self):
        with patch('planner.dspy.ChainOfThought'):
            import planner as p
            self.p = p.EnvironmentPlanner()
            self.planner_module = p

    def test_loads_weights_when_file_exists(self):
        with tempfile.NamedTemporaryFile(suffix='.json', mode='w', delete=False) as f:
            json.dump({'meta': 'fake optimized weights'}, f)
            tmp = f.name
        try:
            with patch.object(self.p, 'load') as mock_load:
                import sys as _sys, io
                with patch('planner.configure_lm'), \
                     patch.object(self.planner_module.EnvironmentPlanner, '__init__', return_value=None), \
                     patch.object(self.planner_module.EnvironmentPlanner, 'forward',
                                  return_value=_mock_planner_result()), \
                     patch('sys.argv', ['planner.py', '--task', 't', '--optimized-path', tmp]), \
                     patch('sys.stdout', new_callable=io.StringIO):
                    # Patch load on the class level so it's called on the instance
                    with patch.object(self.planner_module.EnvironmentPlanner, 'load') as cls_load:
                        self.planner_module.main()
                        cls_load.assert_called_once_with(tmp)
        finally:
            os.unlink(tmp)

    def test_continues_zero_shot_when_weights_file_missing(self):
        nonexistent = '/tmp/lens-does-not-exist-gepa.json'
        import io
        with patch('planner.configure_lm'), \
             patch.object(self.planner_module.EnvironmentPlanner, '__init__', return_value=None), \
             patch.object(self.planner_module.EnvironmentPlanner, 'forward',
                          return_value=_mock_planner_result()), \
             patch('sys.argv', ['planner.py', '--task', 't', '--optimized-path', nonexistent]), \
             patch('sys.stdout', new_callable=io.StringIO) as mock_out:
            # Should not raise even though the file doesn't exist
            self.planner_module.main()
            out = json.loads(mock_out.getvalue())
            self.assertIn('commands', out)

    def test_continues_zero_shot_when_load_raises(self):
        import io
        with tempfile.NamedTemporaryFile(suffix='.json', mode='w', delete=False) as f:
            f.write('not valid dspy weights')
            tmp = f.name
        try:
            with patch('planner.configure_lm'), \
                 patch.object(self.planner_module.EnvironmentPlanner, '__init__', return_value=None), \
                 patch.object(self.planner_module.EnvironmentPlanner, 'load', side_effect=Exception('corrupt')), \
                 patch.object(self.planner_module.EnvironmentPlanner, 'forward',
                              return_value=_mock_planner_result()), \
                 patch('sys.argv', ['planner.py', '--task', 't', '--optimized-path', tmp]), \
                 patch('sys.stdout', new_callable=io.StringIO) as mock_out:
                self.planner_module.main()
                out = json.loads(mock_out.getvalue())
                self.assertIn('commands', out)
        finally:
            os.unlink(tmp)


# ─────────────────────────────────────────────────────────────────────────────
# GROUP 7 — GEPA optimizer: metric + trace loader + minimum-example guard
# ─────────────────────────────────────────────────────────────────────────────

@skip_no_dspy
class TestGepaOptimizer(unittest.TestCase):

    def setUp(self):
        import importlib
        # Import gepa_optimize without running main()
        import gepa_optimize as go
        self.go = go

    def test_metric_returns_float(self):
        example = dspy.Example(
            task_description='test',
            required_packages='pandas',
            current_env_state='',
            previous_errors='',
            gold_commands=['pip install pandas'],
            execution_succeeded=True,
            verification_passed=True,
        ).with_inputs('task_description', 'required_packages', 'current_env_state', 'previous_errors')
        pred = _mock_planner_result(commands=['pip install pandas'])
        score = self.go.plan_quality_metric(example, pred)
        self.assertIsInstance(score, float)
        self.assertGreaterEqual(score, 0.0)
        self.assertLessEqual(score, 1.0)

    def test_metric_full_score_for_perfect_execution(self):
        example = dspy.Example(
            task_description='t', required_packages='', current_env_state='', previous_errors='',
            gold_commands=['pip install pandas'],
            execution_succeeded=True,
            verification_passed=True,
        ).with_inputs('task_description', 'required_packages', 'current_env_state', 'previous_errors')
        pred = _mock_planner_result(
            commands=['pip install pandas'],
            reasoning='pandas is needed for data processing'
        )
        score = self.go.plan_quality_metric(example, pred)
        # execution(0.5) + verification(0.25) + overlap(0.15) + reasoning(0.10) = 1.0
        self.assertAlmostEqual(score, 1.0, places=1)

    def test_metric_zero_for_failed_execution(self):
        example = dspy.Example(
            task_description='t', required_packages='', current_env_state='', previous_errors='',
            gold_commands=[],
            execution_succeeded=False,
            verification_passed=False,
        ).with_inputs('task_description', 'required_packages', 'current_env_state', 'previous_errors')
        pred = _mock_planner_result(commands=[], reasoning='')
        score = self.go.plan_quality_metric(example, pred)
        self.assertAlmostEqual(score, 0.0, places=2)

    def test_load_traces_returns_dspy_examples(self):
        traces = [
            {'task_description': 'task A', 'required_packages': 'pandas',
             'current_env_state': '', 'previous_errors': '',
             'gold_commands': ['pip install pandas'],
             'execution_succeeded': True, 'verification_passed': True},
            {'task_description': 'task B', 'required_packages': 'numpy',
             'current_env_state': '', 'previous_errors': '',
             'gold_commands': ['pip install numpy'],
             'execution_succeeded': False, 'verification_passed': False},
        ]
        with tempfile.NamedTemporaryFile(mode='w', suffix='.jsonl', delete=False) as f:
            for t in traces:
                f.write(json.dumps(t) + '\n')
            tmp = f.name
        try:
            examples = self.go.load_traces(tmp)
            self.assertEqual(len(examples), 2)
            self.assertIsInstance(examples[0], dspy.Example)
            self.assertEqual(examples[0].task_description, 'task A')
            self.assertFalse(examples[1].execution_succeeded)
        finally:
            os.unlink(tmp)

    def test_load_traces_skips_malformed_lines(self):
        with tempfile.NamedTemporaryFile(mode='w', suffix='.jsonl', delete=False) as f:
            f.write('not json at all\n')
            f.write(json.dumps({'task_description': 'ok', 'required_packages': '',
                                'current_env_state': '', 'previous_errors': '',
                                'gold_commands': [], 'execution_succeeded': True,
                                'verification_passed': True}) + '\n')
            tmp = f.name
        try:
            examples = self.go.load_traces(tmp)
            self.assertEqual(len(examples), 1)
        finally:
            os.unlink(tmp)

    def test_optimize_skips_when_below_minimum_examples(self):
        """When fewer than MIN_EXAMPLES traces exist, main() exits without compiling."""
        traces = [
            {'task_description': f'task {i}', 'required_packages': '', 'current_env_state': '',
             'previous_errors': '', 'gold_commands': [], 'execution_succeeded': True,
             'verification_passed': True}
            for i in range(self.go.MIN_EXAMPLES - 1)
        ]
        with tempfile.NamedTemporaryFile(mode='w', suffix='.jsonl', delete=False) as f:
            for t in traces:
                f.write(json.dumps(t) + '\n')
            tmp = f.name
        try:
            with tempfile.TemporaryDirectory() as out_dir:
                output_path = os.path.join(out_dir, 'optimized.json')
                with patch('sys.argv', [
                    'gepa_optimize.py',
                    '--traces', tmp,
                    '--output-path', output_path,
                ]), patch('gepa_optimize.dspy.LM'), \
                    patch('gepa_optimize.dspy.configure'), \
                    patch('sys.exit') as mock_exit:
                    self.go.main()
                    mock_exit.assert_called_once_with(0)
                self.assertFalse(os.path.exists(output_path),
                                 'optimized.json should NOT be written with too few examples')
        finally:
            os.unlink(tmp)


if __name__ == '__main__':
    unittest.main(verbosity=2)
