from datetime import date

import pytest
from django.contrib.auth import get_user_model
from django.core.management import CommandError, call_command

from accounts.models import AlumniProfile, Role, StudentProfile
from benchmarks.best_fit import best_fit_jobs
from benchmarks.config import ODU_CERTIFICATES, ODU_COURSES
from benchmarks.management.commands.seed_demo_students import DEMO_STUDENTS, STORY_STUDENT
from billing.permissions import has_active_subscription
from intelligence.models import EventChat
from surveys.factories import AlumniSurveyResponseFactory
from surveys.models import AlumniSurveyResponse

PASSWORD = 'Zq7!fWbn2'
User = get_user_model()


def run(**options):
    call_command('seed_demo_students', password=PASSWORD, **options)


def profile(email):
    return StudentProfile.objects.get(user__email=email)


def label(score):
    """The readiness label ProfilePage shows for a score."""
    if score >= 85:
        return 'Career ready'
    if score >= 60:
        return 'Building momentum'
    if score >= 30:
        return 'Getting started'
    return 'Just beginning'


def test_refuses_with_debug_off(settings, real_catalog):
    settings.DEBUG = False
    with pytest.raises(CommandError, match='production'):
        run()


def test_runs_in_production_when_allowed(settings, real_catalog):
    settings.DEBUG = False
    run(allow_production=True)
    assert StudentProfile.objects.count() == len(DEMO_STUDENTS)


def test_needs_job_data(settings, db):
    # The autouse fixture leaves no jobs, as if migrations hadn't seeded them.
    settings.DEBUG = True
    with pytest.raises(CommandError, match='migrate'):
        run()


def test_creates_students_with_skills_courses_target_job_and_score(settings, real_catalog):
    settings.DEBUG = True
    run()

    assert StudentProfile.objects.count() == len(DEMO_STUDENTS)
    for data in DEMO_STUDENTS:
        student = profile(data['email'])
        assert student.target_job.soc_code == '15-1252'
        assert student.skills.count() == len(data['skills'])
        assert student.taken_classes.count() == len(data['courses'])
        assert student.certificates.count() == len(data['certificates'])
        assert student.readiness_score is not None
        assert student.user.role.role_name == 'student'
        assert student.user.email_verified
        assert student.user.check_password(PASSWORD)
        # Events is behind the paywall.
        assert has_active_subscription(student.user)


def test_story_student_has_an_account_but_no_profile(settings, real_catalog):
    settings.DEBUG = True
    run()

    taylor = User.objects.get(email=STORY_STUDENT['email'])
    assert taylor.email_verified
    assert taylor.check_password(PASSWORD)
    assert has_active_subscription(taylor)
    assert not StudentProfile.objects.filter(user=taylor).exists()


def test_every_demo_entry_matches_what_the_pickers_offer(settings, real_catalog):
    """Guards against a typo in DEMO_STUDENTS silently scoring nothing."""
    from benchmarks.catalog import skill_catalog

    catalog = {s['name'] for s in skill_catalog()}
    courses = dict(ODU_COURSES)
    for data in DEMO_STUDENTS:
        assert set(data['skills']) <= catalog, data['email']
        assert {code for code, _, _ in data['courses']} <= set(courses), data['email']
        assert {name for name, _ in data['certificates']} <= set(ODU_CERTIFICATES)


def test_demo_students_show_the_intended_story(settings, real_catalog):
    settings.DEBUG = True
    run()

    alex, priya, jordan, marcus = (profile(d['email']) for d in DEMO_STUDENTS)
    # One student in each readiness band on the dashboard...
    assert [label(s.readiness_score) for s in (alex, priya, jordan, marcus)] == [
        'Career ready',
        'Building momentum',
        'Getting started',
        'Just beginning',
    ]
    # ...and Jordan, aiming for Software Developers, fits Data Scientists best.
    assert best_fit_jobs(jordan)[0]['role']['title'] == 'Data Scientists'


def test_rerunning_resets_instead_of_duplicating(settings, real_catalog):
    settings.DEBUG = True
    run()
    first = profile(DEMO_STUDENTS[0]['email'])
    first.skills.all().delete()
    first.taken_classes.all().delete()

    run()

    assert StudentProfile.objects.count() == len(DEMO_STUDENTS)
    assert first.skills.count() == len(DEMO_STUDENTS[0]['skills'])
    assert first.taken_classes.count() == len(DEMO_STUDENTS[0]['courses'])


def test_rerunning_undoes_a_rehearsal(settings, real_catalog):
    """Taylor sets up a profile, asks about an event, converts and takes the
    survey; rerunning puts the account back to a fresh student."""
    settings.DEBUG = True
    run()
    user = User.objects.get(email=STORY_STUDENT['email'])
    StudentProfile.objects.create(
        user=user, student_id='DEMO0005', major='CS', uni='ODU', graduated=True
    )
    user.role = Role.objects.get(role_name='alumni')
    user.save()
    AlumniProfile.objects.create(user=user, graduation_date=date(2026, 12, 7))
    AlumniSurveyResponseFactory(user=user)
    EventChat.objects.create(user=user, event_id='x', question='q', answer='a')

    run()

    user.refresh_from_db()
    assert user.role.role_name == 'student'
    assert not StudentProfile.objects.filter(user=user).exists()
    assert not AlumniProfile.objects.filter(user=user).exists()
    assert not EventChat.objects.filter(user=user).exists()
    assert not AlumniSurveyResponse.objects.filter(user=user).exists()
