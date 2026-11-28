"""Select exact PostgreSQL image references for hosted test fixtures."""
import os

MODE_KEY = 'AUDIT_CI_TEST_POSTGRES_TRANSPORT'
MODE = 'docker-hub-preloaded-v1'
PR_MODE = 'docker-hub-pr-v1'
POSTGRES_ECR = 'public.ecr.aws/docker/library/postgres@sha256:67f41722b7a8cbdb868a44a4995c846eddfdc2973bccb291ce937dce88ad5675'
SUPABASE_ECR = 'public.ecr.aws/supabase/postgres@sha256:21ab971149317ea9cd12a8126fe4ebb34def08c8972956b0958cba0924409dab'
SERVICE_ECR = 'public.ecr.aws/docker/library/postgres@sha256:2d2b8998d31037bf721cfdf764d76ba74171b4fab3431b7f72c27c56ddbdf9e3'
SERVICE_DOCKER_HUB = SERVICE_ECR.replace('public.ecr.aws/docker/library/', '')
SELECTED = {POSTGRES_ECR: POSTGRES_ECR.replace('public.ecr.aws/docker/library/', ''),
            SUPABASE_ECR: SUPABASE_ECR.replace('public.ecr.aws/', ''), SERVICE_ECR: SERVICE_ECR}


def require(ok):
    if not ok:
        raise RuntimeError('Unapproved CI test PostgreSQL transport or image reference')


def transport_environment(environment=None):
    """Forward only validated nonsecret mode markers through scrubbed Python children."""
    env = os.environ if environment is None else environment
    if MODE_KEY not in env:
        return {}
    event = env.get('GITHUB_EVENT_NAME')
    mode = env[MODE_KEY]
    require(type(event) is str and type(mode) is str
            and ((event == 'workflow_dispatch' and mode == MODE)
                 or (event == 'pull_request' and mode == PR_MODE))
            and env.get('CI') == 'true' and env.get('GITHUB_ACTIONS') == 'true')
    return {MODE_KEY: mode, 'CI': 'true', 'GITHUB_ACTIONS': 'true', 'GITHUB_EVENT_NAME': event}


def select_image(reference, environment=None):
    """No arbitrary reference, tag, implicit fallback, credentials or registry rewrite."""
    require(type(reference) is str and reference in SELECTED)
    mode = transport_environment(environment)
    if reference == SERVICE_ECR and mode.get(MODE_KEY) == PR_MODE:
        return SERVICE_DOCKER_HUB
    return SELECTED[reference] if mode else reference


def docker_run_arguments(arguments, environment=None):
    """Only selected CI images gain pull-never; default operator argv is unchanged."""
    if not transport_environment(environment):
        return arguments
    require(type(arguments) is list and all(type(value) is str for value in arguments))
    hub_images = (SELECTED[POSTGRES_ECR], SELECTED[SUPABASE_ECR], SERVICE_DOCKER_HUB)
    if arguments[:2] != ['docker', 'run'] or not any(value in arguments for value in hub_images):
        return arguments
    for index, value in enumerate(arguments):
        if value == '--pull':
            require(index + 1 < len(arguments) and arguments[index + 1] == 'never')
        elif value.startswith('--pull='):
            require(value == '--pull=never')
    if '--pull' in arguments or '--pull=never' in arguments:
        return arguments
    return [*arguments[:2], '--pull=never', *arguments[2:]]
