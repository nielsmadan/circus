import unittest

from catalog import problems, story_url


def surface(**overrides):
    return {
        'id': 'screen.inbox',
        'title': 'Inbox',
        'status': 'covered',
        'sources': ['src/App.tsx'],
        'stories': ['screens-inbox--populated'],
        **overrides,
    }


def check(*surfaces, stories=('screens-inbox--populated',), sources=('src/App.tsx',)):
    return problems({'surfaces': list(surfaces)}, set(stories), lambda path: path in sources)


class ProblemsTest(unittest.TestCase):
    def test_a_resolving_catalog_has_no_problems(self):
        self.assertEqual(check(surface()), [])

    def test_reports_a_story_missing_from_the_build(self):
        self.assertEqual(
            check(surface(stories=['screens-inbox--gone'])),
            ['screen.inbox: no story screens-inbox--gone',
             'story screens-inbox--populated belongs to no surface'],
        )

    def test_reports_a_missing_source(self):
        self.assertEqual(
            check(surface(sources=['src/Removed.tsx'])),
            ['screen.inbox: missing source src/Removed.tsx'],
        )

    def test_reports_a_built_story_no_surface_claims(self):
        self.assertEqual(
            check(surface(), stories=('screens-inbox--populated', 'screens-inbox--new')),
            ['story screens-inbox--new belongs to no surface'],
        )

    def test_gaps_need_a_reason_and_coverage_needs_stories(self):
        self.assertEqual(
            check(
                surface(),
                surface(id='state.more', status='uncovered', stories=[]),
                surface(id='state.tree', status='partial', stories=[], reason='later'),
            ),
            ['state.more: uncovered needs a reason', 'state.tree: partial lists no stories'],
        )

    def test_reports_duplicate_ids(self):
        self.assertEqual(check(surface(), surface()), ['duplicate surface id screen.inbox'])

    def test_story_url_points_at_the_manager(self):
        self.assertEqual(
            story_url('https://example.test/abc/', 'screens-inbox--populated'),
            'https://example.test/abc/?path=/story/screens-inbox--populated',
        )


if __name__ == '__main__':
    unittest.main()
