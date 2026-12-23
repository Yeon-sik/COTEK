#import <UIKit/UIKit.h>
#import <objc/runtime.h>
#import "PersonalOSEntries.h"

static BOOL openShortcut(UIApplicationShortcutItem *item) {
    if ([item.type isEqualToString:@"com.yeonsik.note.quick-capture"]) {
        personal_os_open_quick_capture();
    } else if ([item.type isEqualToString:@"com.yeonsik.note.today-records"]) {
        personal_os_open_today_records();
    } else {
        return NO;
    }
    return YES;
}

// Tauri owns both delegates. Attach only the quick-action callbacks and preserve its scene setup.
@interface PersonalOSHomeActions : NSObject
@end

@implementation PersonalOSHomeActions

- (void)application:(UIApplication *)app performActionForShortcutItem:(UIApplicationShortcutItem *)item
  completionHandler:(void (^)(BOOL))completed {
    completed(openShortcut(item));
}

- (void)windowScene:(UIWindowScene *)scene performActionForShortcutItem:(UIApplicationShortcutItem *)item
  completionHandler:(void (^)(BOOL))completed {
    completed(openShortcut(item));
}

static void addShortcutCallback(Class delegateClass, SEL selector) {
    if (!delegateClass) return;
    Method callback = class_getInstanceMethod(PersonalOSHomeActions.class, selector);
    class_addMethod(delegateClass, selector, method_getImplementation(callback), method_getTypeEncoding(callback));
}

+ (void)load {
    [NSNotificationCenter.defaultCenter addObserver:self selector:@selector(didLaunch:)
                                               name:UIApplicationDidFinishLaunchingNotification object:nil];
}

+ (void)didLaunch:(NSNotification *)notification {
    UIApplication *app = notification.object;
    Class delegateClass = object_getClass(app.delegate);
    if (!delegateClass) return;
    openShortcut(notification.userInfo[UIApplicationLaunchOptionsShortcutItemKey]);
    addShortcutCallback(delegateClass, @selector(application:performActionForShortcutItem:completionHandler:));
    for (UIScene *scene in app.connectedScenes) {
        addShortcutCallback(object_getClass(scene.delegate), @selector(windowScene:performActionForShortcutItem:completionHandler:));
    }

    SEL selector = @selector(application:configurationForConnectingSceneSession:options:);
    Method method = class_getInstanceMethod(delegateClass, selector);
    if (!method) return;
    typedef UISceneConfiguration *(*ConfigureScene)(id, SEL, UIApplication *, UISceneSession *, UISceneConnectionOptions *);
    ConfigureScene original = (ConfigureScene)method_getImplementation(method);
    IMP observing = imp_implementationWithBlock(^UISceneConfiguration *(id receiver, UIApplication *application,
                                                                        UISceneSession *session, UISceneConnectionOptions *options) {
        UISceneConfiguration *config = original(receiver, selector, application, session, options);
        addShortcutCallback(config.delegateClass, @selector(windowScene:performActionForShortcutItem:completionHandler:));
        openShortcut(options.shortcutItem);
        return config;
    });
    class_replaceMethod(delegateClass, selector, observing, method_getTypeEncoding(method));
}
@end
