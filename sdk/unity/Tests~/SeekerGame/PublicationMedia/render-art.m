#import <AppKit/AppKit.h>
// Original geometric artwork, no imported image assets.
void label(NSString *s, CGFloat x, CGFloat y, CGFloat size, NSColor *c) {
 [s drawAtPoint:NSMakePoint(x,y) withAttributes:@{NSFontAttributeName:[NSFont boldSystemFontOfSize:size],NSForegroundColorAttributeName:c}];
}
void target(CGFloat x,CGFloat y,CGFloat r) {
 CGFloat scales[]={1,.76,.48}; NSArray *colors=@[NSColor.whiteColor,[NSColor colorWithCalibratedRed:.12 green:.2 blue:.27 alpha:1],[NSColor colorWithCalibratedRed:.25 green:.9 blue:.65 alpha:1]];
 for(int i=0;i<3;i++){[colors[i] setFill];CGFloat a=r*scales[i];[[NSBezierPath bezierPathWithOvalInRect:NSMakeRect(x-a,y-a,2*a,2*a)] fill];}
 [NSColor.whiteColor setStroke];NSBezierPath *p=[NSBezierPath bezierPath];p.lineWidth=8;[p moveToPoint:NSMakePoint(x-r*1.2,y)];[p lineToPoint:NSMakePoint(x+r*1.2,y)];[p moveToPoint:NSMakePoint(x,y-r*1.2)];[p lineToPoint:NSMakePoint(x,y+r*1.2)];[p stroke];
}
void render(NSString *dir,NSString *name,int w,int h,BOOL icon){
 NSBitmapImageRep *b=[[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:w pixelsHigh:h bitsPerSample:8 samplesPerPixel:4 hasAlpha:YES isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
 [NSGraphicsContext saveGraphicsState];NSGraphicsContext.currentContext=[NSGraphicsContext graphicsContextWithBitmapImageRep:b];
 [[NSColor colorWithCalibratedRed:.045 green:.08 blue:.11 alpha:1] setFill];NSRectFill(NSMakeRect(0,0,w,h));
 if(icon){target(256,280,155);label(@"SDK",190,42,70,NSColor.whiteColor);}else{
 [[NSColor colorWithCalibratedRed:.25 green:.9 blue:.65 alpha:1] setFill];NSRectFill(NSMakeRect(70,551,90,8));
 label(@"AZCADE",70,465,62,NSColor.whiteColor);label(@"SDK VERIFICATION",70,375,64,NSColor.whiteColor);label(@"Tap targets. Test real SDK rounds.",74,295,27,NSColor.lightGrayColor);label(@"DEVELOPER TEST GAME",74,100,24,NSColor.lightGrayColor);label(@"Native login unavailable",74,59,22,NSColor.lightGrayColor);target(1010,334,138);}
 [NSGraphicsContext restoreGraphicsState];NSData *data=[b representationUsingType:NSBitmapImageFileTypePNG properties:@{}];if(![data writeToFile:[dir stringByAppendingPathComponent:name] atomically:YES])exit(2);
}
int main(int argc,const char **argv){@autoreleasepool{if(argc!=2)return 1;NSString *dir=[NSString stringWithUTF8String:argv[1]];render(dir,@"icon.png",512,512,YES);render(dir,@"key-art.png",1280,720,NO);puts("Rendered original icon and key art");}return 0;}
