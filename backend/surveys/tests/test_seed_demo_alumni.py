import pytest
from django.core.management import CommandError, call_command

from accounts.models import AlumniProfile, StudentProfile
from intelligence.models import Job

from ..management.commands.seed_demo_alumni import DEMO_ALUMNI, demo_email
from ..models import AlumniSurveyResponse
from ..results import MIN_RESPONSES_FOR_AVERAGES, report

pytestmark = pytest.mark.django_db


def run(**options):
    call_command('seed_demo_alumni', **options)


def test_refuses_with_debug_off(settings):
    settings.DEBUG = False
    with pytest.raises(CommandError, match='production'):
        run()


def test_needs_job_data(settings):
    settings.DEBUG = True
    Job.objects.all().delete()
    with pytest.raises(CommandError, match='migrate'):
        run()


def test_creates_alumni_like_a_real_conversion(settings):
    settings.DEBUG = True
    run()

    assert AlumniSurveyResponse.objects.count() == len(DEMO_ALUMNI)
    for data in DEMO_ALUMNI:
        response = AlumniSurveyResponse.objects.get(user__email=demo_email(data))
        user = response.user
        assert user.role.role_name == 'alumni'
        assert not user.has_usable_password()
        assert StudentProfile.objects.get(user=user).graduated
        assert AlumniProfile.objects.get(user=user).graduation_date == data['graduated']
        assert response.submitted_at.date() == data['submitted']


def test_dashboard_numbers_for_the_demo(settings):
    settings.DEBUG = True
    run()
    results = report()

    assert results['ratings']['platform_helpfulness_rating']['average'] == 4.0
    # IT services has one response too few for averages, so the story
    # student's response is the one that makes them appear.
    it_services = next(row for row in results['by_industry'] if row['code'] == 'it_services')
    assert it_services['count'] == MIN_RESPONSES_FOR_AVERAGES - 1


def test_rerunning_resets_instead_of_duplicating(settings):
    settings.DEBUG = True
    run()
    AlumniSurveyResponse.objects.update(platform_helpfulness_rating=1)

    run()

    assert AlumniSurveyResponse.objects.count() == len(DEMO_ALUMNI)
    assert not AlumniSurveyResponse.objects.filter(platform_helpfulness_rating=1).exists()
