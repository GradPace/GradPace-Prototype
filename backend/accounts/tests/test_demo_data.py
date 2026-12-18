import pytest
from django.contrib.auth import get_user_model

from benchmarks.management.commands.seed_demo_students import DEMO_STUDENTS, STORY_STUDENT
from intelligence.models import Job
from surveys.management.commands.seed_demo_alumni import DEMO_ALUMNI
from surveys.models import AlumniSurveyResponse

from ..factories import AdminUserFactory, AlumniUserFactory, UserFactory
from ..models import Role, StudentProfile
from .helpers import login

User = get_user_model()

URL = '/api/auth/admin/demo-data/'
PASSWORD = 'Kx9#mTqv4'


def reset(client, user, password=PASSWORD):
    tokens = login(client, user)
    return client.post(
        URL,
        {'password': password},
        content_type='application/json',
        HTTP_AUTHORIZATION=f'Bearer {tokens["access"]}',
    )


# Who can use it
@pytest.mark.django_db
def test_requires_authentication(client):
    assert client.post(URL, {'password': PASSWORD}).status_code == 401


@pytest.mark.django_db
@pytest.mark.parametrize('factory', [UserFactory, AlumniUserFactory])
def test_non_admins_are_forbidden(client, factory):
    assert reset(client, factory()).status_code == 403
    assert not User.objects.filter(email=STORY_STUDENT['email']).exists()


# What it does
@pytest.mark.django_db
def test_creates_every_demo_account(client):
    response = reset(client, AdminUserFactory())

    assert response.status_code == 200
    data = response.json()
    assert [s['email'] for s in data['students']] == [s['email'] for s in DEMO_STUDENTS]
    assert data['story_student'] == STORY_STUDENT['email']
    assert data['alumni'] == len(DEMO_ALUMNI)
    assert data['alumni_helpfulness_average'] == 4.0
    for email in [s['email'] for s in DEMO_STUDENTS] + [STORY_STUDENT['email']]:
        assert User.objects.get(email=email).check_password(PASSWORD)
    assert AlumniSurveyResponse.objects.count() == len(DEMO_ALUMNI)


@pytest.mark.django_db
def test_resets_a_rehearsal(client):
    admin = AdminUserFactory()
    reset(client, admin)
    taylor = User.objects.get(email=STORY_STUDENT['email'])
    StudentProfile.objects.create(user=taylor, student_id='DEMO0005', major='CS', uni='ODU')
    taylor.role = Role.objects.get(role_name='alumni')
    taylor.save()

    assert reset(client, admin).status_code == 200

    taylor.refresh_from_db()
    assert taylor.role.role_name == 'student'
    assert not StudentProfile.objects.filter(user=taylor).exists()
    assert StudentProfile.objects.filter(user__email__startswith='demo.').count() == len(
        DEMO_STUDENTS
    ) + len(DEMO_ALUMNI)


@pytest.mark.django_db
def test_leaves_other_accounts_alone(client):
    admin = AdminUserFactory()
    student = UserFactory()

    reset(client, admin)

    student.refresh_from_db()
    admin.refresh_from_db()
    assert student.role.role_name == 'student'
    assert admin.role.role_name == 'admin'
    assert not admin.check_password(PASSWORD)
    assert not student.check_password(PASSWORD)


@pytest.mark.django_db
def test_demo_students_can_open_the_paid_events_page(client):
    reset(client, AdminUserFactory())
    taylor = User.objects.get(email=STORY_STUDENT['email'])
    tokens = client.post(
        '/api/auth/login/',
        {'email': taylor.email, 'password': PASSWORD},
        content_type='application/json',
    ).json()

    response = client.get(
        '/api/intelligence/events/', HTTP_AUTHORIZATION=f'Bearer {tokens["access"]}'
    )

    assert response.status_code == 200


# Bad requests
@pytest.mark.django_db
def test_password_must_meet_the_site_rules(client):
    response = reset(client, AdminUserFactory(), password='short')

    assert response.status_code == 400
    assert 'password' in response.json()
    assert not User.objects.filter(email=STORY_STUDENT['email']).exists()


@pytest.mark.django_db
def test_without_job_data_nothing_is_created(client):
    Job.objects.all().delete()

    response = reset(client, AdminUserFactory())

    assert response.status_code == 409
    assert 'migrate' in response.json()['detail']
    assert not User.objects.filter(email=STORY_STUDENT['email']).exists()
