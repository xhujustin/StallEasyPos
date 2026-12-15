"""讓集合 API 的兩種網址直接共用路由，保留原請求的認證標頭。"""

class CollectionSlashMiddleware:
    def __init__(self, app, routes):
        self.app = app
        self.collection_paths = {route.path[:-1] for route in routes if route.path.startswith('/api/') and route.path.endswith('/')}

    async def __call__(self, scope, receive, send):
        if scope['type'] == 'http' and scope['path'] in self.collection_paths:
            scope = dict(scope)
            scope['path'] += '/'
            if scope.get('raw_path') is not None:
                scope['raw_path'] += b'/'
        await self.app(scope, receive, send)
