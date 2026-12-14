import sys
from pathlib import Path
sys.path.insert(0,str(Path.cwd()))
import asyncio, json, urllib.request
from sqlalchemy import text
from app.core.database import engine
from app.core.config import settings
async def main():
    result={'access_token_minutes':settings.ACCESS_TOKEN_EXPIRE_MINUTES,'secret_key_length':len(settings.SECRET_KEY),'secret_placeholder_marker':any(x in settings.SECRET_KEY.lower() for x in ['changeme','change-me','your-secret','secret-key'])}
    try:
        async with asyncio.timeout(8):
            async with engine.connect() as c:
                result['db_role'] = dict((await c.execute(text('SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = current_user'))).mappings().one())
                result['db_ssl_enabled']=await c.scalar(text('SHOW ssl'))
                result['db_statement_timeout']=await c.scalar(text('SHOW statement_timeout'))
    except Exception as e:
        result['db_check_error_type']=type(e).__name__
    await engine.dispose()
    try:
        with urllib.request.urlopen('http://127.0.0.1:3000/login',timeout=8) as r:
            result['http_login_status']=r.status
            result['security_headers']={k: bool(r.headers.get(k)) for k in ['Content-Security-Policy','Strict-Transport-Security','X-Content-Type-Options','X-Frame-Options','Referrer-Policy']}
    except Exception as e:
        result['http_check_error_type']=type(e).__name__
    print(json.dumps(result,ensure_ascii=False,indent=2))
asyncio.run(main())
